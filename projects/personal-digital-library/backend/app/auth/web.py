"""Flask glue: cookies, the current user, CSRF and role checks."""

from __future__ import annotations

from functools import wraps
from typing import Callable, TypeVar
from urllib.parse import urlsplit

from flask import Flask, current_app, g, request

from ..config import Config
from ..http import error_response
from .records import ROLE_ADMIN
from .service import AuthContext, AuthService
from .tokens import safe_equals

F = TypeVar("F", bound=Callable)

SERVICE_KEY = "pdl_auth"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_HEADER = "X-CSRF-Token"


def session_cookie_name(config: Config) -> str:
    # The __Host- prefix makes browsers refuse the cookie unless it is Secure, host-only and Path=/.
    return "__Host-pdl_session" if config.cookies_secure else "pdl_session"


LOGIN_COOKIE = "pdl_login"
LOGIN_COOKIE_PATH = "/api/v1/auth/google"


def get_service(app: Flask | None = None) -> AuthService | None:
    return (app or current_app).extensions.get(SERVICE_KEY)


def set_session_cookie(response, config: Config, token: str) -> None:
    response.set_cookie(
        session_cookie_name(config),
        token,
        max_age=config.session_days * 86400,
        httponly=True,
        secure=config.cookies_secure,
        samesite="Lax",
        path="/",
    )


def clear_session_cookie(response, config: Config) -> None:
    response.delete_cookie(session_cookie_name(config), path="/", secure=config.cookies_secure, httponly=True, samesite="Lax")


def current_auth() -> AuthContext | None:
    """The signed-in user for this request, resolved once and re-checked against the database."""
    if "pdl_auth_ctx" not in g:
        service = get_service()
        config: Config = current_app.config["PDL_CONFIG"]
        token = request.cookies.get(session_cookie_name(config))
        g.pdl_auth_ctx = service.authenticate(token) if service else None
    return g.pdl_auth_ctx


def _origin_of(url: str) -> str | None:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}" if parts.scheme and parts.netloc else None


def csrf_problem(config: Config, auth: AuthContext) -> str | None:
    """Returns a reason string if a state-changing request fails CSRF checks, else None."""
    allowed = {o for o in (config.public_origin, *config.cors_origins) if o}
    origin = request.headers.get("Origin") or _origin_of(request.headers.get("Referer", ""))
    if origin is None or origin not in allowed:
        return "origin"
    supplied = request.headers.get(CSRF_HEADER, "")
    if not supplied or not safe_equals(supplied, auth.session.csrf_token):
        return "token"
    return None


def login_required(view: F) -> F:
    """401 unless signed in. State-changing methods must also pass the CSRF checks."""

    @wraps(view)
    def wrapper(*args, **kwargs):
        auth = current_auth()
        if auth is None:
            return error_response("unauthenticated", "Please sign in to continue.", 401)
        if request.method not in SAFE_METHODS:
            config: Config = current_app.config["PDL_CONFIG"]
            if csrf_problem(config, auth):
                return error_response("csrf_failed", "The request could not be verified. Reload the page and try again.", 403)
        return view(*args, **kwargs)

    return wrapper  # type: ignore[return-value]


def admin_required(view: F) -> F:
    """Administrators only. Everyone else (including signed-out visitors) gets 404, so admin
    routes do not even reveal that they exist. The role is read from the database on every request."""

    @wraps(view)
    def wrapper(*args, **kwargs):
        auth = current_auth()
        if auth is None or auth.user.role != ROLE_ADMIN:
            return error_response("not_found", "The requested URL was not found on the server.", 404)
        if request.method not in SAFE_METHODS:
            config: Config = current_app.config["PDL_CONFIG"]
            if csrf_problem(config, auth):
                return error_response("csrf_failed", "The request could not be verified. Reload the page and try again.", 403)
        return view(*args, **kwargs)

    return wrapper  # type: ignore[return-value]
