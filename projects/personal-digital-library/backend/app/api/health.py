"""Health check: the only public endpoint allowed to skip authentication (Blueprint §11)."""

from __future__ import annotations

from datetime import datetime, timezone

from flask import jsonify

from ..db import get_db
from . import api_bp

SERVICE_NAME = "pdl-api"
API_VERSION = "1.0.0-rc.1"


@api_bp.get("/health")
def health():
    # Deliberately minimal: no environment details, paths, or dependency versions.
    return jsonify(
        status="ok",
        service=SERVICE_NAME,
        version=API_VERSION,
        time=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


@api_bp.get("/health/ready")
def ready():
    """Readiness: is the database reachable? Reports a status word only, never connection details."""
    database = get_db()
    if database is None:
        state = "not_configured"
    else:
        state = "ok" if database.ping() else "unavailable"
    healthy = state == "ok"
    body = {
        "status": "ok" if healthy else "degraded",
        "service": SERVICE_NAME,
        "database": state,
        "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    return jsonify(body), (200 if healthy else 503)
