"""Versioned API (`/api/v1`). Mobile clients will use exactly these endpoints, so keep them JSON-only
and free of web-only behaviour."""

from flask import Blueprint, jsonify

from ...auth.routes import session_payload

v1_bp = Blueprint("v1", __name__, url_prefix="/api/v1")


@v1_bp.get("/auth/session")
def auth_session():
    """Who is signed in? Always 200: a signed-out visitor simply gets `authenticated: false`."""
    return jsonify(session_payload())
