"""Personal Digital Library — Flask API (application factory)."""

from __future__ import annotations

from flask import Flask
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import Config
from .db import init_db
from .http import register_http_behaviour
from .ratelimit import LIMITS, init_rate_limiting


def create_app(config: Config | None = None, *, auth_store=None, oidc=None) -> Flask:
    """`auth_store` and `oidc` exist so tests can supply an in-memory store and a fake Google."""
    config = config or Config.from_env()
    app = Flask(__name__)
    app.config["PDL_CONFIG"] = config
    app.config["MAX_CONTENT_LENGTH"] = config.max_content_bytes
    app.config["TESTING"] = config.env == "testing"

    if config.trust_proxy_hops > 0:
        # Only trust X-Forwarded-* from the configured number of proxies, never from arbitrary clients.
        hops = config.trust_proxy_hops
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops, x_host=hops)  # type: ignore[method-assign]

    register_http_behaviour(app, config)
    database = init_db(app, config)
    _init_auth(app, config, database, auth_store, oidc)

    from .api import api_bp
    from .api.health import health, ready
    from .api.v1 import v1_bp

    from .auth.routes import auth_flow_bp

    app.register_blueprint(api_bp)
    app.register_blueprint(v1_bp)
    app.register_blueprint(auth_flow_bp)
    from .platform.routes import bp as platform_bp
    app.register_blueprint(platform_bp)

    limiter = init_rate_limiting(app, config)
    if limiter is not None:
        # Probes used by monitoring and the frontend status indicator are never throttled.
        limiter.exempt(health)
        limiter.exempt(ready)
        limiter.limit(LIMITS["auth"])(auth_flow_bp)  # sign-in start/callback/logout
        limiter.limit(LIMITS["heartbeat"])(app.view_functions["platform.presence"])
        limiter.limit(LIMITS["upload"])(app.view_functions["platform.create_book"])
        limiter.limit(LIMITS["upload"])(app.view_functions["platform.edit_book"])
    return app


def _init_auth(app: Flask, config: Config, database, auth_store, oidc) -> None:
    from .auth.cli import pdl_cli
    from .auth.oidc import GoogleOidc
    from .auth.service import AuthService
    from .auth.store import SqlAlchemyAuthStore
    from .auth.web import SERVICE_KEY

    app.cli.add_command(pdl_cli)
    store = auth_store or (SqlAlchemyAuthStore(database) if database is not None else None)
    if store is None:
        return
    app.extensions["pdl_auth_store"] = store
    if config.auth_enabled:
        assert config.google_client_id and config.google_client_secret  # guaranteed by auth_enabled
        provider = oidc or GoogleOidc(
            client_id=config.google_client_id,
            client_secret=config.google_client_secret,
            redirect_uri=f"{config.public_base_url}/api/v1/auth/google/callback",
        )
        app.extensions[SERVICE_KEY] = AuthService(config, store, provider)
