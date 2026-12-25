import pytest

from app.config import Config, ConfigError


def test_defaults():
    cfg = Config.from_env({})
    assert cfg.env == "development"
    assert cfg.cors_origins == ()
    assert cfg.max_content_bytes == 210 * 1024 * 1024


def test_parses_origins_and_size():
    cfg = Config.from_env(
        {"PDL_CORS_ORIGINS": "http://a.test, https://b.test/", "PDL_MAX_CONTENT_MB": "10"}
    )
    assert cfg.cors_origins == ("http://a.test", "https://b.test")
    assert cfg.max_content_bytes == 10 * 1024 * 1024


@pytest.mark.parametrize(
    "environ",
    [
        {"PDL_ENV": "staging"},
        {"PDL_CORS_ORIGINS": "*"},
        {"PDL_CORS_ORIGINS": "localhost:5173"},
        {"PDL_MAX_CONTENT_MB": "abc"},
        {"PDL_MAX_CONTENT_MB": "0"},
    ],
)
def test_invalid_values_rejected(environ):
    with pytest.raises(ConfigError):
        Config.from_env(environ)


# ── Milestone A0: database, secrets, production safety ──────────────────────────────

GOOD_SECRET = "a" * 32
PROD_OK = {
    "PDL_ENV": "production",
    "PDL_SECRET_KEY": GOOD_SECRET,
    "PDL_DATABASE_URL": "postgresql://pdl_app:pw@db.internal:5432/pdl",
    "PDL_PUBLIC_BASE_URL": "https://library.example.com/",
    "PDL_RATELIMIT_STORAGE_URI": "redis://cache.internal:6379",
    "PDL_GOOGLE_CLIENT_ID": "id.apps.googleusercontent.com",
    "PDL_GOOGLE_CLIENT_SECRET": "google-secret-value",
}


def test_database_url_is_normalised_to_psycopg3():
    for raw in ("postgresql://u:p@localhost/pdl", "postgres://u:p@localhost/pdl", "postgresql+psycopg://u:p@localhost/pdl"):
        assert Config.from_env({"PDL_DATABASE_URL": raw}).database_url == "postgresql+psycopg://u:p@localhost/pdl"


@pytest.mark.parametrize(
    "raw",
    ["sqlite:///x.db", "mysql://u:p@h/db", "postgresql://u:p@localhost", "postgresql:///", "not a url"],
)
def test_bad_database_urls_rejected(raw):
    with pytest.raises(ConfigError):
        Config.from_env({"PDL_DATABASE_URL": raw})


def test_database_is_optional_outside_production():
    cfg = Config.from_env({})
    assert cfg.database_url is None
    assert cfg.secret_key is None


def test_short_secret_rejected():
    with pytest.raises(ConfigError, match="at least 32"):
        Config.from_env({"PDL_SECRET_KEY": "too-short"})


def test_secrets_never_appear_in_repr():
    cfg = Config.from_env({"PDL_SECRET_KEY": GOOD_SECRET, "PDL_DATABASE_URL": "postgresql://u:hunter2@h/db"})
    text = repr(cfg)
    assert GOOD_SECRET not in text
    assert "hunter2" not in text


def test_redact_database_url_hides_password():
    from app.config import redact_database_url

    out = redact_database_url("postgresql+psycopg://pdl_app:hunter2@localhost:5432/pdl")
    assert "hunter2" not in out
    assert "pdl_app" in out and "localhost:5432" in out
    assert redact_database_url(None) == "(not configured)"


def test_production_accepts_a_complete_configuration():
    cfg = Config.from_env(PROD_OK)
    assert cfg.is_production
    assert cfg.public_base_url == "https://library.example.com"
    assert cfg.ratelimit_enabled is True


@pytest.mark.parametrize(
    "missing",
    ["PDL_SECRET_KEY", "PDL_DATABASE_URL", "PDL_PUBLIC_BASE_URL", "PDL_GOOGLE_CLIENT_ID"],
)
def test_production_refuses_to_start_without_required_values(missing):
    environ = {k: v for k, v in PROD_OK.items() if k not in (missing, "PDL_GOOGLE_CLIENT_SECRET" if missing == "PDL_GOOGLE_CLIENT_ID" else missing)}
    with pytest.raises(ConfigError, match=missing):
        Config.from_env(environ)


@pytest.mark.parametrize(
    "override",
    [
        {"PDL_PUBLIC_BASE_URL": "http://library.example.com"},
        {"PDL_RATELIMIT_ENABLED": "false"},
        {"PDL_RATELIMIT_STORAGE_URI": "memory://"},
    ],
)
def test_production_refuses_unsafe_values(override):
    with pytest.raises(ConfigError, match="Unsafe production configuration"):
        Config.from_env({**PROD_OK, **override})


def test_production_lists_every_problem_at_once():
    with pytest.raises(ConfigError) as info:
        Config.from_env({"PDL_ENV": "production"})
    message = str(info.value)
    assert "PDL_SECRET_KEY" in message and "PDL_DATABASE_URL" in message and "PDL_PUBLIC_BASE_URL" in message


def test_ratelimit_defaults_and_proxy_hops():
    assert Config.from_env({}).ratelimit_enabled is True
    assert Config.from_env({"PDL_ENV": "testing"}).ratelimit_enabled is False
    assert Config.from_env({"PDL_TRUST_PROXY_HOPS": "1"}).trust_proxy_hops == 1
    assert Config.from_env({}).trust_proxy_hops == 0
    with pytest.raises(ConfigError):
        Config.from_env({"PDL_TRUST_PROXY_HOPS": "-1"})
    with pytest.raises(ConfigError):
        Config.from_env({"PDL_RATELIMIT_ENABLED": "maybe"})


def test_google_credentials_must_come_as_a_pair_and_stay_secret():
    with pytest.raises(ConfigError, match="together"):
        Config.from_env({"PDL_GOOGLE_CLIENT_ID": "only-id"})
    with pytest.raises(ConfigError, match="together"):
        Config.from_env({"PDL_GOOGLE_CLIENT_SECRET": "only-secret"})
    cfg = Config.from_env({"PDL_GOOGLE_CLIENT_ID": "id", "PDL_GOOGLE_CLIENT_SECRET": "very-secret-value"})
    assert "very-secret-value" not in repr(cfg)


def test_auth_is_enabled_only_when_everything_it_needs_is_present():
    base = {
        "PDL_GOOGLE_CLIENT_ID": "id",
        "PDL_GOOGLE_CLIENT_SECRET": "secret",
        "PDL_SECRET_KEY": GOOD_SECRET,
        "PDL_PUBLIC_BASE_URL": "http://localhost:5173",
    }
    assert Config.from_env(base).auth_enabled is True
    for missing in base:
        assert Config.from_env({k: v for k, v in base.items() if k != missing and not (missing == "PDL_GOOGLE_CLIENT_ID" and k == "PDL_GOOGLE_CLIENT_SECRET") and not (missing == "PDL_GOOGLE_CLIENT_SECRET" and k == "PDL_GOOGLE_CLIENT_ID")}).auth_enabled is False


def test_session_lifetimes_are_configurable_and_validated():
    cfg = Config.from_env({"PDL_SESSION_DAYS": "14", "PDL_SESSION_IDLE_DAYS": "2"})
    assert (cfg.session_days, cfg.session_idle_days) == (14, 2)
    with pytest.raises(ConfigError):
        Config.from_env({"PDL_SESSION_DAYS": "0"})
