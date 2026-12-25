"""End-to-end tests of Google sign-in, sessions, CSRF and roles against a fake Google and an
in-memory store. Everything here is security-critical: forged, replayed or tampered input must fail."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import pytest

from app import create_app
from app.auth.oidc import GoogleOidc
from app.auth.service import sanitise_return_to
from app.config import Config
from tests.support.fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle
from tests.support.memory_store import MemoryAuthStore

ORIGIN = "http://localhost:5173"
SECRET = "s" * 40


class Clock:
    def __init__(self):
        self.now = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.now

    def advance(self, **kwargs):
        self.now += timedelta(**kwargs)


@pytest.fixture()
def google():
    return FakeGoogle()


@pytest.fixture()
def store():
    return MemoryAuthStore()


@pytest.fixture()
def clock():
    return Clock()


@pytest.fixture()
def config():
    return Config(
        env="testing",
        cors_origins=(ORIGIN,),
        secret_key=SECRET,
        public_base_url=ORIGIN,
        google_client_id=CLIENT_ID,
        google_client_secret=CLIENT_SECRET,
    )


@pytest.fixture()
def app(config, store, google, clock):
    oidc = GoogleOidc(
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
        redirect_uri=f"{ORIGIN}/api/v1/auth/google/callback",
        http=google,
        jwk_client=google.jwk_client,
    )
    application = create_app(config, auth_store=store, oidc=oidc)
    # Use the controllable clock for all session logic.
    from app.auth.web import SERVICE_KEY

    application.extensions[SERVICE_KEY]._now = clock
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


def start(client, google, return_to="/library"):
    res = client.get("/api/v1/auth/google/start", query_string={"return_to": return_to})
    assert res.status_code == 303
    params = google.parse_authorization_url(res.headers["Location"])
    google.last_nonce = params["nonce"]
    return res, params


def sign_in(client, google, return_to="/library"):
    res, params = start(client, google, return_to)
    done = client.get("/api/v1/auth/google/callback", query_string={"code": "auth-code", "state": params["state"]})
    return done, params


def _session_cookie(response) -> str:
    """The callback sets two cookies (clears the login binding, sets the session); pick the session one."""
    return next(c for c in response.headers.getlist("Set-Cookie") if "pdl_session=" in c)


def csrf_headers(client):
    token = client.get("/api/v1/auth/session").get_json()["csrfToken"]
    return {"Origin": ORIGIN, "X-CSRF-Token": token}


# ── the happy path ─────────────────────────────────────────────────────────────

def test_start_redirects_to_google_with_pkce_state_and_nonce(client, google):
    res, params = start(client, google)
    assert res.headers["Location"].startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert params["client_id"] == CLIENT_ID
    assert params["redirect_uri"] == f"{ORIGIN}/api/v1/auth/google/callback"
    assert params["response_type"] == "code"
    assert params["scope"] == "openid email profile"
    assert params["code_challenge_method"] == "S256"
    assert len(params["state"]) >= 40 and len(params["nonce"]) >= 40 and len(params["code_challenge"]) == 43
    assert "client_secret" not in res.headers["Location"]
    cookie = res.headers["Set-Cookie"]
    assert "pdl_login=" in cookie and "HttpOnly" in cookie and "SameSite=Lax" in cookie


def test_sign_in_creates_account_and_session(client, google, store):
    done, _ = sign_in(client, google)
    assert done.status_code == 303
    assert done.headers["Location"] == "/library"
    cookie = _session_cookie(done)
    assert "pdl_session=" in cookie and "HttpOnly" in cookie and "SameSite=Lax" in cookie

    me = client.get("/api/v1/auth/session").get_json()
    assert me["authenticated"] is True
    assert me["user"]["email"] == "ada@example.com"  # normalised
    assert me["user"]["fullName"] == "Ada Lovelace"
    assert me["user"]["role"] == "USER" and me["user"]["status"] == "ACTIVE"
    assert len(store.users) == 1
    # The exchange used the verifier that matches the challenge, plus the secret, server to server.
    sent = google.token_requests[0]
    assert sent["client_secret"] == CLIENT_SECRET and sent["grant_type"] == "authorization_code" and sent["code_verifier"]


def test_session_token_is_stored_only_as_a_hash(client, google, store):
    done, _ = sign_in(client, google)
    raw = _session_cookie(done).split("pdl_session=")[1].split(";")[0]
    assert raw and all(raw not in s.token_hash and s.token_hash != raw for s in store.sessions.values())


def test_returning_user_keeps_the_same_account_even_if_the_email_changes(client, google, store):
    sign_in(client, google)
    client.post("/api/v1/auth/logout", headers=csrf_headers(client))
    google.next_claims = {"email": "ada.new@example.com", "name": "Ada L."}
    sign_in(client, google)
    assert len(store.users) == 1
    me = client.get("/api/v1/auth/session").get_json()
    assert me["user"]["email"] == "ada.new@example.com" and me["user"]["fullName"] == "Ada L."


def test_same_email_but_different_google_subject_is_a_different_account(client, google, store):
    sign_in(client, google)
    client.post("/api/v1/auth/logout", headers=csrf_headers(client))
    google.next_claims = {"sub": "another-google-sub"}
    sign_in(client, google)
    assert len(store.users) == 2  # email is never used to merge accounts


def test_signed_out_visitor_gets_a_clean_answer(client):
    body = client.get("/api/v1/auth/session").get_json()
    assert body == {"authenticated": False, "googleEnabled": True}


# ── forged, replayed and tampered sign-ins ──────────────────────────────────────

def test_callback_with_unknown_state_is_rejected(client, google):
    start(client, google)
    res = client.get("/api/v1/auth/google/callback", query_string={"code": "x", "state": "forged"})
    assert res.headers["Location"] == "/login?error=invalid_state"
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False


def test_state_cannot_be_replayed(client, google):
    _, params = start(client, google)
    first = client.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]})
    assert first.headers["Location"] == "/library"
    again = client.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]})
    assert again.headers["Location"] == "/login?error=invalid_state"


def test_login_cannot_be_completed_in_a_different_browser(app, google):
    victim, attacker = app.test_client(), app.test_client()
    _, params = start(attacker, google)  # attacker starts a login and gets a valid state
    # The victim is tricked into opening the callback URL: they do not have the attacker's binding cookie.
    res = victim.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]})
    assert res.headers["Location"] == "/login?error=invalid_state"
    assert victim.get("/api/v1/auth/session").get_json()["authenticated"] is False


def test_expired_login_attempt_is_rejected(client, google, clock):
    _, params = start(client, google)
    clock.advance(minutes=11)
    res = client.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]})
    assert res.headers["Location"] == "/login?error=invalid_state"


@pytest.mark.parametrize(
    "claims, error",
    [
        ({"aud": "someone-elses-client-id"}, "invalid_token"),
        ({"iss": "https://evil.example.com"}, "invalid_token"),
        ({"exp": 1_000_000_000}, "invalid_token"),
        ({"nonce": "not-the-nonce"}, "invalid_token"),
        ({"email_verified": False}, "email_not_verified"),
        ({"email": None}, "email_missing"),
        ({"sub": None}, "invalid_token"),
    ],
)
def test_bad_id_tokens_are_rejected(client, google, store, claims, error):
    google.next_claims = claims
    # `nonce` override must replace the real one even though the fake adds it last
    done, _ = sign_in(client, google)
    assert done.headers["Location"] == f"/login?error={error}"
    assert store.users == {} and store.sessions == {}


def test_token_signed_with_the_wrong_key_is_rejected(client, google, store):
    google.sign_with_wrong_key = True
    done, _ = sign_in(client, google)
    assert done.headers["Location"] == "/login?error=invalid_token"
    assert store.users == {}


def test_unsigned_token_is_rejected(client, google, store):
    import jwt as pyjwt

    _, params = start(client, google)
    forged = pyjwt.encode({"sub": "x", "aud": CLIENT_ID, "iss": "https://accounts.google.com", "email": "a@b.c", "email_verified": True, "nonce": params["nonce"], "iat": 1, "exp": 4_000_000_000}, key=None, algorithm="none", headers={"kid": "test-key-1"})
    google.id_token = lambda **_: forged  # type: ignore[method-assign]
    done = client.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]})
    assert done.headers["Location"] == "/login?error=invalid_token"
    assert store.users == {}


def test_google_refusing_the_code_is_reported_without_details(client, google):
    google.token_status = 400
    done, _ = sign_in(client, google)
    assert done.headers["Location"] == "/login?error=token_exchange_failed"


def test_user_cancelling_at_google_gets_a_friendly_code(client):
    res = client.get("/api/v1/auth/google/callback", query_string={"error": "access_denied"})
    assert res.headers["Location"] == "/login?error=access_denied"


# ── redirects ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("bad", ["https://evil.example.com", "//evil.example.com", "/\\evil", "javascript:alert(1)", "/api/v1/auth/logout", "", None, "/a\nb"])
def test_return_to_cannot_leave_the_site(bad):
    assert sanitise_return_to(bad) == "/"


@pytest.mark.parametrize("good", ["/", "/library", "/read/abc?page=3", "/collections/x#y"])
def test_return_to_accepts_local_paths(good):
    assert sanitise_return_to(good) == good


def test_open_redirect_attempt_lands_on_home(client, google):
    done, _ = sign_in(client, google, return_to="https://evil.example.com/steal")
    assert done.headers["Location"] == "/"


# ── sessions ────────────────────────────────────────────────────────────────────

def test_logout_invalidates_the_session_on_the_server(client, google, store):
    sign_in(client, google)
    stolen_cookie = client.get_cookie("pdl_session").value
    res = client.post("/api/v1/auth/logout", headers=csrf_headers(client))
    assert res.status_code == 200 and res.get_json() == {"authenticated": False}
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False
    # Replaying the old cookie in a fresh browser still fails: the session is revoked server-side.
    other = client.application.test_client()
    other.set_cookie("pdl_session", stolen_cookie, domain="localhost")
    assert other.get("/api/v1/auth/session").get_json()["authenticated"] is False
    assert all(s.revoked_at is not None for s in store.sessions.values())


def test_logout_requires_csrf_when_signed_in(client, google):
    sign_in(client, google)
    res = client.post("/api/v1/auth/logout")  # no Origin / token, as a cross-site form would send
    assert res.status_code == 403 and res.get_json()["error"]["code"] == "csrf_failed"
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is True


def test_logout_without_a_session_is_harmless(client):
    assert client.post("/api/v1/auth/logout").status_code == 200


def test_session_expires_after_the_absolute_lifetime(client, google, clock):
    sign_in(client, google)
    clock.advance(days=29)
    client.get("/api/v1/auth/session")  # keeps it active
    clock.advance(days=3)
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False


def test_session_expires_after_being_idle(client, google, clock):
    sign_in(client, google)
    clock.advance(days=8)
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False


def test_activity_keeps_a_session_alive_past_the_idle_limit(client, google, clock):
    sign_in(client, google)
    for _ in range(3):
        clock.advance(days=5)
        assert client.get("/api/v1/auth/session").get_json()["authenticated"] is True


def test_signing_in_again_replaces_the_old_session(client, google, store):
    sign_in(client, google)
    first = client.get_cookie("pdl_session").value
    sign_in(client, google)
    assert client.get_cookie("pdl_session").value != first
    assert sum(1 for s in store.sessions.values() if s.revoked_at is None) == 1


# ── suspension ──────────────────────────────────────────────────────────────────

def test_suspended_user_loses_access_immediately(client, google, store):
    sign_in(client, google)
    user_id = next(iter(store.users))
    store.suspend(user_id)
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False


def test_suspended_user_cannot_sign_in(client, google, store):
    sign_in(client, google)
    client.post("/api/v1/auth/logout", headers=csrf_headers(client))
    store.suspend(next(iter(store.users)))
    done, _ = sign_in(client, google)
    assert done.headers["Location"] == "/login?error=account_suspended"
    assert client.get("/api/v1/auth/session").get_json()["authenticated"] is False


# ── CSRF and roles ──────────────────────────────────────────────────────────────

def _protected_app(app):
    from app.auth.web import admin_required, login_required

    @app.post("/test/user-action")
    @login_required
    def user_action():
        return {"ok": True}

    @app.get("/test/admin-data")
    @admin_required
    def admin_data():
        return {"secret": "admin only"}

    @app.post("/test/admin-action")
    @admin_required
    def admin_action():
        return {"done": True}

    return app


def test_state_changing_requests_need_origin_and_token(app, google):
    client = _protected_app(app).test_client()
    assert client.post("/test/user-action").status_code == 401  # not signed in
    sign_in(client, google)
    assert client.post("/test/user-action").status_code == 403
    assert client.post("/test/user-action", headers={"Origin": ORIGIN}).status_code == 403  # no token
    wrong = {"Origin": ORIGIN, "X-CSRF-Token": "x" * 43}
    assert client.post("/test/user-action", headers=wrong).status_code == 403
    cross_site = {**csrf_headers(client), "Origin": "https://evil.example.com"}
    assert client.post("/test/user-action", headers=cross_site).status_code == 403
    assert client.post("/test/user-action", headers=csrf_headers(client)).status_code == 200


def test_ordinary_users_and_visitors_cannot_see_admin_routes(app, google):
    client = _protected_app(app).test_client()
    assert client.get("/test/admin-data").status_code == 404
    sign_in(client, google)
    res = client.get("/test/admin-data")
    assert res.status_code == 404  # same answer as for a route that does not exist
    assert "admin only" not in res.get_data(as_text=True)
    assert client.post("/test/admin-action", headers=csrf_headers(client)).status_code == 404


def test_admin_role_comes_from_the_database_not_from_the_client(app, google, store):
    client = _protected_app(app).test_client()
    sign_in(client, google)
    # Nothing the browser sends can elevate: forged cookies, headers or query strings are ignored.
    forged = {"X-Role": "ADMIN", "X-User-Role": "ADMIN", **csrf_headers(client)}
    assert client.get("/test/admin-data?role=ADMIN", headers=forged).status_code == 404
    client.set_cookie("role", "ADMIN", domain="localhost")
    assert client.get("/test/admin-data").status_code == 404
    # Only a server-side change makes them an administrator.
    user_id = next(iter(store.users))
    store.set_role(user_id, "ADMIN", reason="cli_promote")
    assert client.get("/test/admin-data").status_code == 200
    assert client.post("/test/admin-action").status_code == 403  # still needs CSRF
    assert client.post("/test/admin-action", headers=csrf_headers(client)).status_code == 200
    # ...and demoting takes effect on the very next request.
    store.users[user_id].role = "USER"
    assert client.get("/test/admin-data").status_code == 404


def test_the_last_admin_cannot_be_demoted(app, google, store):
    from app.auth.store import LastAdminError

    client = app.test_client()
    sign_in(client, google)
    user_id = next(iter(store.users))
    store.set_role(user_id, "ADMIN", reason="cli_promote")
    with pytest.raises(LastAdminError):
        store.set_role(user_id, "USER", reason="cli_demote")
    assert store.audit[0]["action"] == "admin.role_changed"


def test_no_endpoint_can_grant_admin(app):
    """There must be no route that accepts a role. A new such route would have to be added on purpose."""
    names = {str(rule) for rule in app.url_map.iter_rules()}
    assert not any("role" in n or "promote" in n for n in names if n.startswith("/api"))


def test_auth_is_disabled_cleanly_when_google_is_not_configured(store):
    app = create_app(Config(env="testing"), auth_store=store)
    client = app.test_client()
    assert client.get("/api/v1/auth/session").get_json() == {"authenticated": False, "googleEnabled": False}
    res = client.get("/api/v1/auth/google/start")
    assert res.status_code == 503 and res.get_json()["error"]["code"] == "google_not_configured"
    assert client.get("/api/v1/auth/google/callback").headers["Location"] == "/login?error=not_configured"


def test_secure_cookies_use_the_host_prefix_in_https_deployments(store, google):
    config = Config(env="testing", secret_key=SECRET, public_base_url="https://library.example.com", google_client_id=CLIENT_ID, google_client_secret=CLIENT_SECRET)
    oidc = GoogleOidc(client_id=CLIENT_ID, client_secret=CLIENT_SECRET, redirect_uri="https://library.example.com/api/v1/auth/google/callback", http=google, jwk_client=google.jwk_client)
    client = create_app(config, auth_store=store, oidc=oidc).test_client()
    res = client.get("/api/v1/auth/google/start", base_url="https://library.example.com")
    assert "Secure" in res.headers["Set-Cookie"]
    params = google.parse_authorization_url(res.headers["Location"])
    google.last_nonce = params["nonce"]
    done = client.get("/api/v1/auth/google/callback", query_string={"code": "c", "state": params["state"]}, base_url="https://library.example.com")
    cookie = _session_cookie(done)
    assert "__Host-pdl_session=" in cookie and "Secure" in cookie and "Path=/" in cookie and "Domain" not in cookie
