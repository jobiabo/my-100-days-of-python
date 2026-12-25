"""Application configuration, read from environment variables.

No secrets are hard-coded. Missing optional values fall back to safe development defaults. In production the
security-sensitive values (secret key, database URL, HTTPS public URL, shared rate-limit
storage) are *required*: the application refuses to start without them.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from urllib.parse import urlsplit, urlunsplit


class ConfigError(ValueError):
    """Raised when an environment variable holds an invalid value."""


def _parse_int(name: str, raw: str | None, default: int, minimum: int = 1) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be an integer, got {raw!r}") from exc
    if value < minimum:
        raise ConfigError(f"{name} must be >= {minimum}, got {value}")
    return value


def _parse_origins(raw: str | None) -> tuple[str, ...]:
    if not raw:
        return ()
    origins = tuple(o.strip().rstrip("/") for o in raw.split(",") if o.strip())
    for origin in origins:
        if origin == "*":
            raise ConfigError(
                "PDL_CORS_ORIGINS must list explicit origins; a wildcard is not allowed."
            )
        if not origin.startswith(("http://", "https://")):
            raise ConfigError(f"Invalid CORS origin {origin!r}: must start with http:// or https://")
    return origins


def _parse_bool(name: str, raw: str | None, default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    value = raw.strip().lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise ConfigError(f"{name} must be true or false, got {raw!r}")


_PG_SCHEMES = {"postgresql", "postgres", "postgresql+psycopg"}


def normalise_database_url(name: str, raw: str | None) -> str | None:
    """Accepts PostgreSQL URLs only and pins the psycopg 3 driver. Returns None when unset."""
    if raw is None or raw.strip() == "":
        return None
    raw = raw.strip()
    parts = urlsplit(raw)
    if parts.scheme not in _PG_SCHEMES:
        raise ConfigError(
            f"{name} must be a PostgreSQL URL (postgresql://user:password@host:5432/dbname)."
        )
    if not parts.hostname and "host=" not in parts.query:
        raise ConfigError(f"{name} has no host.")
    if not parts.path.strip("/"):
        raise ConfigError(f"{name} has no database name.")
    return urlunsplit(("postgresql+psycopg", parts.netloc, parts.path, parts.query, ""))


def redact_database_url(url: str | None) -> str:
    """Safe to log: the password is replaced."""
    if not url:
        return "(not configured)"
    parts = urlsplit(url)
    if parts.password is None:
        return url
    host = parts.hostname or ""
    port = f":{parts.port}" if parts.port else ""
    user = f"{parts.username}:" if parts.username else ""
    return urlunsplit((parts.scheme, f"{user}***@{host}{port}", parts.path, parts.query, ""))


MIN_SECRET_LENGTH = 32


@dataclass(frozen=True)
class Config:
    env: str = "development"
    cors_origins: tuple[str, ...] = field(default_factory=tuple)
    max_content_bytes: int = 210 * 1024 * 1024
    # PostgreSQL (psycopg 3 driver). None = the API runs without a database (A0 allows this).
    database_url: str | None = field(default=None, repr=False)
    # Used from Milestone A (sessions/CSRF). Never logged or returned by any endpoint.
    secret_key: str | None = field(default=None, repr=False)
    # Public HTTPS address of the site (frontend + API on one origin). Required in production.
    public_base_url: str | None = None
    ratelimit_enabled: bool = False
    ratelimit_storage_uri: str = "memory://"
    # Number of reverse proxies in front of Flask whose X-Forwarded-* headers may be trusted.
    trust_proxy_hops: int = 0
    # Google OpenID Connect (Milestone A). The secret exists only in the server environment.
    google_client_id: str | None = None
    google_client_secret: str | None = field(default=None, repr=False)
    session_days: int = 30  # absolute lifetime
    session_idle_days: int = 7  # signed out after this long without activity
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_timeout: int = 30

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def auth_enabled(self) -> bool:
        """Google sign-in works only when the client id/secret, the session secret and the public URL are configured."""
        return bool(self.google_client_id and self.google_client_secret and self.secret_key and self.public_base_url)

    @property
    def cookies_secure(self) -> bool:
        return self.is_production or bool(self.public_base_url and self.public_base_url.startswith("https://"))

    @property
    def public_origin(self) -> str | None:
        if not self.public_base_url:
            return None
        parts = urlsplit(self.public_base_url)
        return f"{parts.scheme}://{parts.netloc}"

    @classmethod
    def from_env(cls, environ: dict[str, str] | None = None) -> "Config":
        e = os.environ if environ is None else environ
        env = (e.get("PDL_ENV") or "development").strip().lower()
        if env not in {"development", "testing", "production"}:
            raise ConfigError(f"PDL_ENV must be development, testing or production, got {env!r}")
        max_mb = _parse_int("PDL_MAX_CONTENT_MB", e.get("PDL_MAX_CONTENT_MB"), 210)
        database_url = normalise_database_url("PDL_DATABASE_URL", e.get("PDL_DATABASE_URL"))
        secret_key = (e.get("PDL_SECRET_KEY") or "").strip() or None
        if secret_key is not None and len(secret_key) < MIN_SECRET_LENGTH:
            raise ConfigError(
                f"PDL_SECRET_KEY must be at least {MIN_SECRET_LENGTH} characters. Generate one with: "
                'python -c "import secrets; print(secrets.token_hex(32))"'
            )
        public_base_url = (e.get("PDL_PUBLIC_BASE_URL") or "").strip().rstrip("/") or None
        if public_base_url and not public_base_url.startswith(("http://", "https://")):
            raise ConfigError("PDL_PUBLIC_BASE_URL must start with http:// or https://")
        ratelimit_enabled = _parse_bool("PDL_RATELIMIT_ENABLED", e.get("PDL_RATELIMIT_ENABLED"), env != "testing")
        ratelimit_storage_uri = (e.get("PDL_RATELIMIT_STORAGE_URI") or "memory://").strip()
        trust_proxy_hops = _parse_int("PDL_TRUST_PROXY_HOPS", e.get("PDL_TRUST_PROXY_HOPS"), 0, minimum=0)
        google_client_id = (e.get("PDL_GOOGLE_CLIENT_ID") or "").strip() or None
        google_client_secret = (e.get("PDL_GOOGLE_CLIENT_SECRET") or "").strip() or None
        if bool(google_client_id) != bool(google_client_secret):
            raise ConfigError("PDL_GOOGLE_CLIENT_ID and PDL_GOOGLE_CLIENT_SECRET must be set together.")
        session_days = _parse_int("PDL_SESSION_DAYS", e.get("PDL_SESSION_DAYS"), 30, minimum=1)
        session_idle_days = _parse_int("PDL_SESSION_IDLE_DAYS", e.get("PDL_SESSION_IDLE_DAYS"), 7, minimum=1)

        if env == "production":
            problems: list[str] = []
            if secret_key is None:
                problems.append("PDL_SECRET_KEY is required")
            if database_url is None:
                problems.append("PDL_DATABASE_URL is required")
            if not public_base_url or not public_base_url.startswith("https://"):
                problems.append("PDL_PUBLIC_BASE_URL must be set to your https:// address")
            if google_client_id is None:
                problems.append("PDL_GOOGLE_CLIENT_ID and PDL_GOOGLE_CLIENT_SECRET are required")
            if not ratelimit_enabled:
                problems.append("PDL_RATELIMIT_ENABLED must not be false")
            if ratelimit_storage_uri.startswith("memory://"):
                problems.append(
                    "PDL_RATELIMIT_STORAGE_URI must point at shared storage such as redis://host:6379 "
                    "(in-memory limits are per worker process and would not be enforced correctly)"
                )
            if problems:
                raise ConfigError("Unsafe production configuration: " + "; ".join(problems) + ".")

        return cls(
            env=env,
            cors_origins=_parse_origins(e.get("PDL_CORS_ORIGINS")),
            max_content_bytes=max_mb * 1024 * 1024,
            database_url=database_url,
            secret_key=secret_key,
            public_base_url=public_base_url,
            ratelimit_enabled=ratelimit_enabled,
            ratelimit_storage_uri=ratelimit_storage_uri,
            trust_proxy_hops=trust_proxy_hops,
            google_client_id=google_client_id,
            google_client_secret=google_client_secret,
            session_days=session_days,
            session_idle_days=session_idle_days,
            db_pool_size=_parse_int("PDL_DB_POOL_SIZE",e.get("PDL_DB_POOL_SIZE"),5),
            db_max_overflow=_parse_int("PDL_DB_MAX_OVERFLOW",e.get("PDL_DB_MAX_OVERFLOW"),10,minimum=0),
            db_pool_timeout=_parse_int("PDL_DB_POOL_TIMEOUT",e.get("PDL_DB_POOL_TIMEOUT"),30),
        )
