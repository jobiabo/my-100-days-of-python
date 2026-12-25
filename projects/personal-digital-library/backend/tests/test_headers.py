from app import create_app
from app.config import Config


def test_api_responses_cannot_be_rendered_framed_or_scripted(client):
    res = client.get("/api/health")
    csp = res.headers["Content-Security-Policy"]
    assert "default-src 'none'" in csp
    assert "frame-ancestors 'none'" in csp
    assert res.headers["X-Frame-Options"] == "DENY"
    assert "camera=()" in res.headers["Permissions-Policy"]


def test_error_responses_carry_the_same_headers(client):
    res = client.get("/api/does-not-exist")
    assert res.status_code == 404
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert "Content-Security-Policy" in res.headers


def test_hsts_only_in_production(client):
    assert "Strict-Transport-Security" not in client.get("/api/health").headers
    prod = create_app(Config(env="production")).test_client()
    assert prod.get("/api/health").headers["Strict-Transport-Security"].startswith("max-age=")


def test_v1_blueprint_is_registered_and_empty(app, client):
    assert "v1" in app.blueprints
    res = client.get("/api/v1/anything")
    assert res.status_code == 404
    assert res.get_json()["error"]["code"] == "not_found"


def test_existing_health_contract_is_unchanged(client):
    assert set(client.get("/api/health").get_json()) == {"status", "service", "version", "time"}


def test_readiness_without_a_database_reports_not_configured(client):
    res = client.get("/api/health/ready")
    assert res.status_code == 503
    body = res.get_json()
    assert body["database"] == "not_configured"
    assert body["status"] == "degraded"
    assert set(body) == {"status", "service", "database", "time"}


def test_proxy_headers_ignored_unless_configured():
    untrusted = create_app(Config(env="testing")).test_client()
    seen = {}

    @untrusted.application.get("/ip")
    def ip():
        from flask import request

        seen["addr"] = request.remote_addr
        return "ok"

    untrusted.get("/ip", headers={"X-Forwarded-For": "203.0.113.9"})
    assert seen["addr"] != "203.0.113.9"

    trusted_app = create_app(Config(env="testing", trust_proxy_hops=1))

    @trusted_app.get("/ip")
    def ip2():
        from flask import request

        seen["addr2"] = request.remote_addr
        return "ok"

    trusted_app.test_client().get("/ip", headers={"X-Forwarded-For": "203.0.113.9"})
    assert seen["addr2"] == "203.0.113.9"
