"""In-memory AuthStore with the same behaviour as the PostgreSQL one (used to test the auth logic)."""

from __future__ import annotations

import uuid
from copy import copy
from dataclasses import replace
from datetime import datetime

from app.auth.records import ROLE_ADMIN, STATUS_ACTIVE, GoogleProfile, LoginAttempt, SessionRecord, UserRecord
from app.auth.store import LastAdminError


class MemoryAuthStore:
    def __init__(self) -> None:
        self.users: dict[str, UserRecord] = {}
        self.subjects: dict[str, str] = {}  # google sub -> user id
        self.sessions: dict[str, SessionRecord] = {}
        self.attempts: dict[str, LoginAttempt] = {}
        self.audit: list[dict] = []

    def create_login_attempt(self, attempt):
        self.attempts[attempt.state_hash] = copy(attempt)

    def consume_login_attempt(self, state_hash, now):
        a = self.attempts.get(state_hash)
        if a is None or a.used_at is not None or a.expires_at <= now:
            return None
        a.used_at = now
        return copy(a)

    def upsert_google_user(self, profile: GoogleProfile, now: datetime):
        user_id = self.subjects.get(profile.subject)
        if user_id:
            u = self.users[user_id]
            u.full_name, u.email, u.avatar_url, u.last_login_at = profile.full_name, profile.email, profile.avatar_url, now
            return copy(u), False
        u = UserRecord(str(uuid.uuid4()), profile.full_name, profile.email, profile.avatar_url, "USER", STATUS_ACTIVE, now, now)
        self.users[u.id] = u
        self.subjects[profile.subject] = u.id
        return copy(u), True

    def create_session(self, session):
        self.sessions[session.id] = copy(session)

    def get_session(self, token_hash):
        for s in self.sessions.values():
            if s.token_hash == token_hash:
                return copy(s), copy(self.users[s.user_id])
        return None

    def touch_session(self, session_id, now):
        self.sessions[session_id].last_active_at = now

    def revoke_session(self, session_id, now):
        s = self.sessions[session_id]
        if s.revoked_at is None:
            s.revoked_at = now

    def revoke_user_sessions(self, user_id, now):
        n = 0
        for s in self.sessions.values():
            if s.user_id == user_id and s.revoked_at is None:
                s.revoked_at = now
                n += 1
        return n

    def purge_expired(self, now):
        pass

    def find_users_by_email(self, email):
        return [copy(u) for u in self.users.values() if u.email == email.strip().lower()]

    def count_active_admins(self):
        return sum(1 for u in self.users.values() if u.role == ROLE_ADMIN and u.status == STATUS_ACTIVE)

    def set_role(self, user_id, new_role, *, reason):
        u = self.users[user_id]
        if u.role == new_role:
            return copy(u)
        if u.role == ROLE_ADMIN and u.status == STATUS_ACTIVE and self.count_active_admins() <= 1:
            raise LastAdminError("This is the last active administrator.")
        self.audit.append({"action": "admin.role_changed", "target_id": user_id, "previous_role": u.role, "new_role": new_role, "reason": reason})
        u.role = new_role
        return copy(u)

    # test helpers
    def suspend(self, user_id):
        self.users[user_id] = replace(self.users[user_id], status="SUSPENDED")
