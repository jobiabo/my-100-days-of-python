"""WSGI entry point. Development: `flask --app wsgi run` (see README)."""

from pathlib import Path

from app.env_file import load_env_file

# One `.env` at the repository root is shared with the frontend (see .env.example).
load_env_file(Path(__file__).resolve().parent.parent / ".env")

from app import create_app  # noqa: E402  (must come after the environment is loaded)

app = create_app()
