import pytest

pytest.importorskip("sqlalchemy", reason="SQLAlchemy is not installed (pip install -r requirements.txt)")
pytest.importorskip("psycopg", reason="psycopg is not installed (pip install -r requirements.txt)")

from app import create_app  # noqa: E402
from app.config import Config  # noqa: E402


def test_unreachable_database_reports_unavailable_without_details():
    # Port 1 refuses connections immediately; the response must say so without leaking the URL.
    app = create_app(Config(env="testing", database_url="postgresql+psycopg://secretuser:secretpw@127.0.0.1:1/nodb"))
    try:
        res = app.test_client().get("/api/health/ready")
    finally:
        app.extensions["pdl_db"].dispose()
    assert res.status_code == 503
    assert res.get_json()["database"] == "unavailable"
    assert "secretuser" not in res.get_data(as_text=True)
    assert "secretpw" not in res.get_data(as_text=True)
