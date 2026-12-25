"""Sign-in and session rules. Framework-free so it can be tested thoroughly."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from ..config import Config
from .oidc import GoogleOidc, OidcError
from .records import STATUS_ACTIVE, LoginAttempt, SessionRecord, UserRecord
from .store import AuthStore
from .tokens import hash_token, new_code_verifier, new_token, pkce_challenge, safe_equals

LOGIN_ATTEMPT_TTL = timedelta(minutes=10)
TOUCH_INTERVAL = timedelta(seconds=60)
MAX_RETURN_TO = 512


class AuthFailure(Exception):
    """A sign-in problem with a stable `code` the UI turns into an understandable message."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class AuthContext:
    user: UserRecord
    session: SessionRecord


@dataclass(frozen=True)
class LoginRedirect:
    url: str
    binding_token: str


@dataclass(frozen=True)
class LoginSuccess:
    session_token: str
    user: UserRecord
    created: bool
    return_to: str


def sanitise_return_to(value: object) -> str:
    """Only same-site absolute paths are allowed, so sign-in can never redirect to another website."""
    if not isinstance(value, str) or not value:
        return "/"
    if len(value) > MAX_RETURN_TO or not value.startswith("/") or value.startswith("//"):
        return "/"
    if "\\" in value or any(ord(c) < 32 or ord(c) == 127 for c in value):
        return "/"
    if value == "/api" or value.startswith("/api/"):
        return "/"
    return value


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AuthService:
    def __init__(
        self,
        config: Config,
        store: AuthStore,
        oidc: GoogleOidc,
        now: Callable[[], datetime] = _utcnow,
    ) -> None:
        assert config.secret_key, "AuthService requires PDL_SECRET_KEY"
        self._config = config
        self._store = store
        self._oidc = oidc
        self._now = now
        self._key = config.secret_key

    def _hash(self, token: str) -> str:
        return hash_token(self._key, token)

    # ── sign-in ────────────────────────────────────────────────────────────────

    def begin_login(self, return_to: object, *, force_login: bool = False) -> LoginRedirect:
        state, nonce, binding = new_token(), new_token(), new_token()
        verifier = new_code_verifier()
        now = self._now()
        self._store.create_login_attempt(
            LoginAttempt(
                state_hash=self._hash(state),
                nonce=nonce,
                code_verifier=verifier,
                binding_hash=self._hash(binding),
                return_to=sanitise_return_to(return_to),
                created_at=now,
                expires_at=now + LOGIN_ATTEMPT_TTL,
            )
        )
        url = self._oidc.authorization_url(state=state, nonce=nonce, code_challenge=pkce_challenge(verifier), force_login=force_login)
        return LoginRedirect(url=url, binding_token=binding)

    def complete_login(
        self,
        *,
        code: str | None,
        state: str | None,
        binding_token: str | None,
        user_agent: str | None,
        previous_session_token: str | None = None,
    ) -> LoginSuccess:
        if not code or not state or not binding_token:
            raise AuthFailure("invalid_state")
        now = self._now()
        attempt = self._store.consume_login_attempt(self._hash(state), now)  # single use: replays find nothing
        if attempt is None or not safe_equals(attempt.binding_hash, self._hash(binding_token)):
            raise AuthFailure("invalid_state")

        try:
            id_token = self._oidc.exchange_code(code, attempt.code_verifier)
            profile = self._oidc.verify_id_token(id_token, expected_nonce=attempt.nonce)
        except OidcError as exc:
            raise AuthFailure(exc.code) from exc

        user, created = self._store.upsert_google_user(profile, now)
        if user.status != STATUS_ACTIVE:
            raise AuthFailure("account_suspended")

        if previous_session_token:  # never reuse an old session id after signing in (fixation defence)
            previous = self._store.get_session(self._hash(previous_session_token))
            if previous is not None:
                self._store.revoke_session(previous[0].id, now)

        token = new_token()
        self._store.create_session(
            SessionRecord(
                id=_new_uuid(),
                user_id=user.id,
                token_hash=self._hash(token),
                csrf_token=new_token(),
                created_at=now,
                last_active_at=now,
                expires_at=now + timedelta(days=self._config.session_days),
                user_agent=(user_agent or "")[:200] or None,
            )
        )
        try:
            self._store.purge_expired(now)  # housekeeping must never block a sign-in
        except Exception:  # noqa: BLE001
            pass
        return LoginSuccess(session_token=token, user=user, created=created, return_to=attempt.return_to)

    # ── sessions ───────────────────────────────────────────────────────────────

    def authenticate(self, token: str | None) -> AuthContext | None:
        if not token:
            return None
        found = self._store.get_session(self._hash(token))
        if found is None:
            return None
        session, user = found
        now = self._now()
        if session.revoked_at is not None or session.expires_at <= now:
            return None
        if session.last_active_at + timedelta(days=self._config.session_idle_days) <= now:
            return None
        if user.status != STATUS_ACTIVE:  # suspension takes effect on the very next request
            self._store.revoke_session(session.id, now)
            return None
        if now - session.last_active_at >= TOUCH_INTERVAL:
            self._store.touch_session(session.id, now)
            session.last_active_at = now
        return AuthContext(user=user, session=session)

    def logout(self, token: str | None) -> None:
        if not token:
            return
        found = self._store.get_session(self._hash(token))
        if found is not None:
            self._store.revoke_session(found[0].id, self._now())


def _new_uuid() -> str:
    import uuid

    return str(uuid.uuid4())
