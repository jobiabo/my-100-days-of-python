def test_health_ok(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.get_json()
    assert body["status"] == "ok"
    assert body["service"] == "pdl-api"
    assert "time" in body


def test_health_does_not_leak_internals(client):
    body = client.get("/api/health").get_json()
    assert set(body) == {"status", "service", "version", "time"}


def test_health_rejects_post(client):
    res = client.post("/api/health")
    assert res.status_code == 405
    assert res.get_json()["error"]["code"] == "method_not_allowed"


def test_unknown_route_returns_json_404(client):
    res = client.get("/api/nope")
    assert res.status_code == 404
    assert res.get_json()["error"]["code"] == "not_found"


def test_security_headers_present(client):
    res = client.get("/api/health")
    assert res.headers["Cache-Control"] == "no-store"
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["Referrer-Policy"] == "no-referrer"


def test_cors_allows_listed_origin_only(client):
    ok = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
    bad = client.get("/api/health", headers={"Origin": "http://evil.example"})
    assert "Access-Control-Allow-Origin" not in bad.headers
    none = client.get("/api/health")
    assert "Access-Control-Allow-Origin" not in none.headers
