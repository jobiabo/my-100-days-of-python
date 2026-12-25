"""REST API blueprint. Feature routes are added here as milestones land."""

from flask import Blueprint

api_bp = Blueprint("api", __name__, url_prefix="/api")

from . import health  # noqa: E402,F401  (registers routes on api_bp)
