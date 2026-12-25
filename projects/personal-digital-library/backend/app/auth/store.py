"""Storage for accounts, sessions and sign-in attempts.

`AuthStore` is the interface the auth logic depends on. `SqlAlchemyAuthStore` is the PostgreSQL
implementation; the test-suite uses an in-memory implementation so the security-critical logic can
be tested without a database.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Protocol

from .records import (
    ROLE_ADMIN,
    ROLE_USER,
    STATUS_ACTIVE,
    GoogleProfile,
    LoginAttempt,
    SessionRecord,
    UserRecord,
)

if TYPE_CHECKING:  # pragma: no cover
    from ..db import Database


class LastAdminError(Exception):
    """Raised when a change would leave the platform without an active administrator."""


class AuthStore(Protocol):
    def create_login_attempt(self, attempt: LoginAttempt) -> None: ...

    def consume_login_attempt(self, state_hash: str, now: datetime) -> LoginAttempt | None:
        """Atomically marks an unused, unexpired attempt as used and returns it; otherwise None."""
        ...

    def upsert_google_user(self, profile: GoogleProfile, now: datetime) -> tuple[UserRecord, bool]:
        """Finds the account for this Google `sub` or creates it. Never matches on email. Returns (user, created)."""
        ...

    def create_session(self, session: SessionRecord) -> None: ...
    def get_session(self, token_hash: str) -> tuple[SessionRecord, UserRecord] | None: ...
    def touch_session(self, session_id: str, now: datetime) -> None: ...
    def revoke_session(self, session_id: str, now: datetime) -> None: ...
    def revoke_user_sessions(self, user_id: str, now: datetime) -> int: ...
    def purge_expired(self, now: datetime) -> None: ...

    # Used by the `flask pdl` administration commands.
    def find_users_by_email(self, email: str) -> list[UserRecord]: ...
    def count_active_admins(self) -> int: ...
    def set_role(self, user_id: str, new_role: str, *, reason: str) -> UserRecord:
        """Changes a role and writes the audit record in the same transaction. Refuses to remove the last admin."""
        ...


def _user(row) -> UserRecord:
    return UserRecord(
        id=str(row.id),
        full_name=row.full_name,
        email=row.email,
        avatar_url=row.avatar_url,
        role=row.role,
        status=row.status,
        created_at=row.created_at,
        last_login_at=row.last_login_at,
    )


def _session(row) -> SessionRecord:
    return SessionRecord(
        id=str(row.id),
        user_id=str(row.user_id),
        token_hash=row.token_hash,
        csrf_token=row.csrf_token,
        created_at=row.created_at,
        last_active_at=row.last_active_at,
        expires_at=row.expires_at,
        revoked_at=row.revoked_at,
        user_agent=row.user_agent,
    )


class SqlAlchemyAuthStore:
    def __init__(self, database: Database) -> None:
        self._db = database

    def create_login_attempt(self, attempt: LoginAttempt) -> None:
        from ..models import OAuthLoginAttempt

        with self._db.session() as s:
            s.add(
                OAuthLoginAttempt(
                    state_hash=attempt.state_hash,
                    nonce=attempt.nonce,
                    code_verifier=attempt.code_verifier,
                    binding_hash=attempt.binding_hash,
                    return_to=attempt.return_to,
                    created_at=attempt.created_at,
                    expires_at=attempt.expires_at,
                )
            )

    def consume_login_attempt(self, state_hash: str, now: datetime) -> LoginAttempt | None:
        from sqlalchemy import update

        from ..models import OAuthLoginAttempt as A

        with self._db.session() as s:
            row = s.execute(
                update(A)
                .where(A.state_hash == state_hash, A.used_at.is_(None), A.expires_at > now)
                .values(used_at=now)
                .returning(A.nonce, A.code_verifier, A.binding_hash, A.return_to, A.created_at, A.expires_at)
            ).first()
        if row is None:
            return None
        return LoginAttempt(
            state_hash=state_hash,
            nonce=row.nonce,
            code_verifier=row.code_verifier,
            binding_hash=row.binding_hash,
            return_to=row.return_to,
            created_at=row.created_at,
            expires_at=row.expires_at,
            used_at=now,
        )

    def upsert_google_user(self, profile: GoogleProfile, now: datetime) -> tuple[UserRecord, bool]:
        from sqlalchemy import select
        from sqlalchemy.exc import IntegrityError

        from ..models import AuthIdentity, User

        for _attempt in range(2):  # the second pass handles two simultaneous first sign-ins
            try:
                with self._db.session() as s:
                    identity = s.scalar(
                        select(AuthIdentity).where(AuthIdentity.provider == "google", AuthIdentity.subject == profile.subject)
                    )
                    if identity is not None:
                        user = s.get(User, identity.user_id)
                        user.full_name, user.email, user.avatar_url = profile.full_name, profile.email, profile.avatar_url
                        if user.status == STATUS_ACTIVE:
                            user.last_login_at = now
                        s.flush()
                        return _user(user), False
                    user = User(
                        full_name=profile.full_name,
                        email=profile.email,
                        avatar_url=profile.avatar_url,
                        role=ROLE_USER,
                        status=STATUS_ACTIVE,
                        created_at=now,
                        last_login_at=now,
                    )
                    s.add(user)
                    s.flush()
                    s.add(AuthIdentity(user_id=user.id, provider="google", subject=profile.subject, created_at=now))
                    s.flush()
                    return _user(user), True
            except IntegrityError:
                continue
        raise RuntimeError("Could not create or find the account after a concurrent sign-in.")

    def create_session(self, session: SessionRecord) -> None:
        from ..models import UserSession

        with self._db.session() as s:
            s.add(
                UserSession(
                    id=uuid.UUID(session.id),
                    user_id=uuid.UUID(session.user_id),
                    token_hash=session.token_hash,
                    csrf_token=session.csrf_token,
                    created_at=session.created_at,
                    last_active_at=session.last_active_at,
                    expires_at=session.expires_at,
                    user_agent=session.user_agent,
                )
            )

    def get_session(self, token_hash: str) -> tuple[SessionRecord, UserRecord] | None:
        from sqlalchemy import select

        from ..models import User, UserSession

        with self._db.session() as s:
            row = s.execute(select(UserSession, User).join(User, User.id == UserSession.user_id).where(UserSession.token_hash == token_hash)).first()
            if row is None:
                return None
            return _session(row[0]), _user(row[1])

    def touch_session(self, session_id: str, now: datetime) -> None:
        from sqlalchemy import update

        from ..models import UserSession

        with self._db.session() as s:
            s.execute(update(UserSession).where(UserSession.id == uuid.UUID(session_id)).values(last_active_at=now))

    def revoke_session(self, session_id: str, now: datetime) -> None:
        from sqlalchemy import update

        from ..models import UserSession

        with self._db.session() as s:
            s.execute(
                update(UserSession)
                .where(UserSession.id == uuid.UUID(session_id), UserSession.revoked_at.is_(None))
                .values(revoked_at=now)
            )

    def revoke_user_sessions(self, user_id: str, now: datetime) -> int:
        from sqlalchemy import update

        from ..models import UserSession

        with self._db.session() as s:
            result = s.execute(
                update(UserSession)
                .where(UserSession.user_id == uuid.UUID(user_id), UserSession.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            return result.rowcount or 0

    def purge_expired(self, now: datetime) -> None:
        from sqlalchemy import delete, or_

        from ..models import OAuthLoginAttempt, UserSession

        with self._db.session() as s:
            s.execute(delete(OAuthLoginAttempt).where(OAuthLoginAttempt.expires_at < now - timedelta(days=1)))
            s.execute(
                delete(UserSession).where(
                    or_(UserSession.expires_at < now, UserSession.revoked_at < now - timedelta(days=30))
                )
            )

    def find_users_by_email(self, email: str) -> list[UserRecord]:
        from sqlalchemy import select

        from ..models import User

        with self._db.session() as s:
            return [_user(u) for u in s.scalars(select(User).where(User.email == email.strip().lower()).order_by(User.created_at))]

    def count_active_admins(self) -> int:
        from sqlalchemy import func, select

        from ..models import User

        with self._db.session() as s:
            return int(s.scalar(select(func.count()).select_from(User).where(User.role == ROLE_ADMIN, User.status == STATUS_ACTIVE)) or 0)

    def set_role(self, user_id: str, new_role: str, *, reason: str) -> UserRecord:
        from sqlalchemy import func, select

        from .. import audit
        from ..models import User

        with self._db.session() as s:
            # Lock all admin rows so two simultaneous demotions cannot both pass the last-admin check.
            s.scalars(select(User.id).where(User.role == ROLE_ADMIN).order_by(User.id).with_for_update()).all()
            user = s.scalar(select(User).where(User.id == uuid.UUID(user_id)).with_for_update())
            if user is None:
                raise LookupError("user not found")
            previous = user.role
            if previous == new_role:
                return _user(user)
            if previous == ROLE_ADMIN and new_role != ROLE_ADMIN:
                admins = s.scalar(select(func.count()).select_from(User).where(User.role == ROLE_ADMIN, User.status == STATUS_ACTIVE))
                if user.status == STATUS_ACTIVE and (admins or 0) <= 1:
                    raise LastAdminError("This is the last active administrator.")
            user.role = new_role
            audit.record(
                s,
                actor_user_id=None,  # performed from the server command line, not through the web
                action="admin.role_changed",
                target_type="user",
                target_id=user.id,
                metadata={"previous_role": previous, "new_role": new_role, "reason": reason},
            )
            s.flush()
            return _user(user)
