"""Rate limiting (Flask-Limiter). Memory storage in development; Redis in production.

Later milestones attach the named limits below to their routes, e.g.
    limiter = current_app.extensions["pdl_limiter"]
    limiter.limit(LIMITS["auth"])(view_function)
"""

from __future__ import annotations

from flask import Flask, request

from .config import Config

EXTENSION_KEY = "pdl_limiter"

DEFAULT_LIMITS = ["300 per minute", "5000 per hour"]
LIMITS = {
    "auth": "30 per minute",
    "heartbeat": "4 per minute",
    "events": "60 per minute",
    "upload": "20 per hour",
    "feedback": "10 per hour",
}


def init_rate_limiting(app: Flask, config: Config):
    """Returns the Limiter, or None when disabled. Exceeding a limit raises HTTP 429, which the
    existing JSON error handler turns into {"error": {"code": "too_many_requests", ...}}."""
    if not config.ratelimit_enabled:
        return None
    try:
        from flask_limiter import Limiter
        from flask_limiter.util import get_remote_address
    except ImportError as exc:  # pragma: no cover - depends on the local environment
        raise RuntimeError(
            "Flask-Limiter is not installed. Run: pip install -r requirements-dev.txt "
            "(or set PDL_RATELIMIT_ENABLED=false for a throw-away local run)."
        ) from exc

    def rate_key():
        # Many readers share a carrier/NAT IP. Authenticated users need their own budget.
        if request.path.startswith("/api/v1/") and (not request.path.startswith("/api/v1/auth/") or request.path=="/api/v1/auth/session"):
            from .auth.web import current_auth
            auth = current_auth()
            if auth:
                return "account:" + auth.user.id
        return "ip:" + get_remote_address()

    limiter = Limiter(
        rate_key,
        app=app,
        default_limits=DEFAULT_LIMITS,
        storage_uri=config.ratelimit_storage_uri,
        headers_enabled=True,
    )
    app.extensions[EXTENSION_KEY] = limiter
    return limiter
