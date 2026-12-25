import pytest

pytest.importorskip("flask_limiter", reason="Flask-Limiter is not installed (pip install -r requirements.txt)")

from app import create_app  # noqa: E402
from app.config import Config  # noqa: E402


def make_app():
    return create_app(Config(env="testing", ratelimit_enabled=True))


def test_exceeding_a_limit_returns_the_json_error_shape():
    app = make_app()
    limiter = app.extensions["pdl_limiter"]

    @app.get("/limited")
    @limiter.limit("2 per minute")
    def limited():
        return "ok"

    client = app.test_client()
    assert client.get("/limited").status_code == 200
    assert client.get("/limited").status_code == 200
    blocked = client.get("/limited")
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "too_many_requests"
    assert "Content-Security-Policy" in blocked.headers


def test_health_probes_are_never_throttled():
    client = make_app().test_client()
    for _ in range(320):  # above the 300/minute default
        assert client.get("/api/health").status_code == 200
    assert client.get("/api/health/ready").status_code in (200, 503)


def test_limiter_is_off_by_default_in_testing():
    assert "pdl_limiter" not in create_app(Config(env="testing")).extensions
