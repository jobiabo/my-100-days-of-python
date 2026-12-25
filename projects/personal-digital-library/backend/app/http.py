"""Cross-cutting HTTP behaviour: security headers, CORS allow-list, JSON errors."""

from __future__ import annotations

from flask import Flask, Response, jsonify, request, g
from time import perf_counter
from uuid import uuid4
from werkzeug.exceptions import HTTPException

from .config import Config


def error_response(code: str, message: str, status: int) -> tuple[Response, int]:
    return jsonify({"error": {"code": code, "message": message}}), status


def register_http_behaviour(app: Flask, config: Config) -> None:
    allowed_origins = set(config.cors_origins)

    @app.before_request
    def request_context():
        g.request_id = uuid4().hex
        g.request_start = perf_counter()

    @app.after_request
    def add_headers(response: Response) -> Response:
        response.headers["X-Request-ID"] = g.get("request_id", uuid4().hex)
        if response.status_code >= 500:
            app.logger.error("request_failed request_id=%s endpoint=%s method=%s status=%s elapsed_ms=%d",
                response.headers["X-Request-ID"], request.endpoint, request.method, response.status_code,
                (perf_counter()-g.get("request_start",perf_counter()))*1000)
        # The API returns user-specific data; never let shared caches store it.
        response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        # The API only returns JSON or file bytes: it must never be rendered, framed or script-capable.
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        )
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        if config.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

        origin = request.headers.get("Origin")
        if origin and origin in allowed_origins:
            # Explicit allow-list only. No credentials are enabled at this stage;
            # the authentication transport is an open decision for Milestone 8.
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers.add("Vary", "Origin")
        return response

    @app.errorhandler(HTTPException)
    def handle_http_error(exc: HTTPException):
        return error_response(
            (exc.name or "error").lower().replace(" ", "_"),
            exc.description or exc.name or "Error",
            exc.code or 500,
        )

    from sqlalchemy.exc import TimeoutError as PoolTimeout
    @app.errorhandler(PoolTimeout)
    def handle_pool_timeout(exc):
        response,status=error_response("service_busy","The service is busy. Please retry shortly.",503)
        response.headers["Retry-After"]="5"
        return response,status

    @app.errorhandler(Exception)
    def handle_unexpected_error(exc: Exception):
        # Log the full error server-side; never leak internals (or any document data) to clients.
        app.logger.exception("Unhandled error", exc_info=exc)
        return error_response("internal_error", "An unexpected error occurred.", 500)
