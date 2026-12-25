"""HTTP endpoints for authentication.

    GET  /api/v1/auth/session           who am I? (never errors for signed-out visitors)
    GET  /api/v1/auth/google/start      begin Google sign-in / sign-up (same flow)
    GET  /api/v1/auth/google/callback   Google redirects back here
    POST /api/v1/auth/logout            end the session
"""

from __future__ import annotations

from urllib.parse import quote

from flask import Blueprint, current_app, jsonify, make_response, redirect, request

from ..config import Config
from ..http import error_response
from .service import AuthFailure
from .web import (
    LOGIN_COOKIE,
    LOGIN_COOKIE_PATH,
    clear_session_cookie,
    current_auth,
    get_service,
    session_cookie_name,
    set_session_cookie,
)

# Strictly rate limited (see create_app); the harmless `session` check lives on the normal v1 blueprint.
auth_flow_bp = Blueprint("auth_flow", __name__, url_prefix="/api/v1/auth")

# Google's own error values -> our stable codes.
_PROVIDER_ERRORS = {"access_denied": "access_denied"}


def _config() -> Config:
    return current_app.config["PDL_CONFIG"]


def _login_redirect(code: str):
    """Sends the browser back to the sign-in page with a stable error code (no details)."""
    response = redirect(f"/login?error={quote(code)}", code=303)
    response.delete_cookie(LOGIN_COOKIE, path=LOGIN_COOKIE_PATH)
    return response


def session_payload() -> dict:
    config = _config()
    auth = current_auth()
    body: dict = {"authenticated": False, "googleEnabled": get_service() is not None}
    if auth is not None:
        u = auth.user
        body.update(
            authenticated=True,
            csrfToken=auth.session.csrf_token,
            user={"id": u.id, "fullName": u.full_name, "email": u.email, "avatarUrl": u.avatar_url, "role": u.role, "status": u.status},
        )
    return body


@auth_flow_bp.get("/google/start")
def google_start():
    service = get_service()
    if service is None:
        return error_response("google_not_configured", "Google sign-in is not set up on this server yet.", 503)
    config = _config()
    try:
        login = service.begin_login(request.args.get("return_to"), force_login=request.args.get("reauth") == "1")
    except Exception:  # noqa: BLE001 - the database may be down; never leak details
        current_app.logger.exception("Could not start Google sign-in")
        return error_response("service_unavailable", "Sign-in is temporarily unavailable. Please try again shortly.", 503)
    response = redirect(login.url, code=303)
    response.set_cookie(
        LOGIN_COOKIE,
        login.binding_token,
        max_age=600,
        httponly=True,
        secure=config.cookies_secure,
        samesite="Lax",  # the return from Google is a top-level GET, which Lax allows
        path=LOGIN_COOKIE_PATH,
    )
    return response


@auth_flow_bp.get("/google/callback")
def google_callback():
    service = get_service()
    if service is None:
        return _login_redirect("not_configured")
    config = _config()
    provider_error = request.args.get("error")
    if provider_error:
        return _login_redirect(_PROVIDER_ERRORS.get(provider_error, "provider_error"))
    try:
        result = service.complete_login(
            code=request.args.get("code"),
            state=request.args.get("state"),
            binding_token=request.cookies.get(LOGIN_COOKIE),
            user_agent=request.headers.get("User-Agent"),
            previous_session_token=request.cookies.get(session_cookie_name(config)),
        )
    except AuthFailure as failure:
        return _login_redirect(failure.code)
    except Exception:  # noqa: BLE001
        current_app.logger.exception("Google sign-in failed unexpectedly")
        return _login_redirect("server_error")
    response = redirect(result.return_to, code=303)
    response.delete_cookie(LOGIN_COOKIE, path=LOGIN_COOKIE_PATH)
    set_session_cookie(response, config, result.session_token)
    return response


@auth_flow_bp.post("/logout")
def logout():
    """Idempotent. A signed-in caller must pass CSRF checks; the cookie is always cleared."""
    config = _config()
    service = get_service()
    auth = current_auth()
    if auth is not None:
        from .web import csrf_problem

        if csrf_problem(config, auth):
            return error_response("csrf_failed", "The request could not be verified. Reload the page and try again.", 403)
    if service is not None:
        service.logout(request.cookies.get(session_cookie_name(config)))
    response = make_response(jsonify({"authenticated": False}))
    clear_session_cookie(response, config)
    return response
