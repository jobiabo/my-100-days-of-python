"""Plain data objects exchanged between the auth logic and its storage."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

ROLE_USER = "USER"
ROLE_ADMIN = "ADMIN"
STATUS_ACTIVE = "ACTIVE"
STATUS_SUSPENDED = "SUSPENDED"


@dataclass
class UserRecord:
    id: str
    full_name: str
    email: str
    avatar_url: str | None
    role: str
    status: str
    created_at: datetime
    last_login_at: datetime | None = None


@dataclass
class SessionRecord:
    id: str
    user_id: str
    token_hash: str
    csrf_token: str
    created_at: datetime
    last_active_at: datetime
    expires_at: datetime
    revoked_at: datetime | None = None
    user_agent: str | None = None


@dataclass
class LoginAttempt:
    """One in-flight Google sign-in. Single use, short lived."""

    state_hash: str
    nonce: str
    code_verifier: str
    binding_hash: str
    return_to: str
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None = None


@dataclass(frozen=True)
class GoogleProfile:
    subject: str
    email: str
    full_name: str
    avatar_url: str | None
