"""SqlAlchemyAuthStore against real PostgreSQL (skipped without PDL_TEST_DATABASE_URL).
Mirrors the guarantees the in-memory store gives the logic tests."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.auth.records import GoogleProfile, LoginAttempt, SessionRecord

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)


@pytest.fixture()
def store(migrated_engine):
    from sqlalchemy import text

    from app.db import Database
    from app.auth.store import SqlAlchemyAuthStore

    with migrated_engine.begin() as connection:  # clean slate for each test
        connection.execute(text("TRUNCATE oauth_login_attempts, user_sessions, auth_identities, admin_audit_logs, users CASCADE"))
    database = Database(str(migrated_engine.url.render_as_string(hide_password=False)))
    yield SqlAlchemyAuthStore(database)
    database.dispose()


def profile(sub="sub-1", email="ada@example.com", name="Ada"):
    return GoogleProfile(subject=sub, email=email, full_name=name, avatar_url=None)


def test_first_sign_in_creates_the_account_and_later_ones_reuse_it(store):
    user, created = store.upsert_google_user(profile(), NOW)
    assert created is True and user.role == "USER" and user.status == "ACTIVE"
    again, created_again = store.upsert_google_user(profile(email="new@example.com", name="Ada L."), NOW + timedelta(days=1))
    assert created_again is False and again.id == user.id
    assert again.email == "new@example.com" and again.full_name == "Ada L."


def test_same_email_with_a_different_subject_is_a_different_account(store):
    a, _ = store.upsert_google_user(profile(sub="a"), NOW)
    b, _ = store.upsert_google_user(profile(sub="b"), NOW)
    assert a.id != b.id
    assert len(store.find_users_by_email("ADA@example.com")) == 2


def test_login_attempt_is_single_use_and_expires(store):
    attempt = LoginAttempt("h" * 64, "n", "v", "b" * 64, "/library", NOW, NOW + timedelta(minutes=10))
    store.create_login_attempt(attempt)
    assert store.consume_login_attempt("h" * 64, NOW + timedelta(minutes=1)) is not None
    assert store.consume_login_attempt("h" * 64, NOW + timedelta(minutes=2)) is None
    store.create_login_attempt(LoginAttempt("e" * 64, "n", "v", "b" * 64, "/", NOW, NOW + timedelta(minutes=10)))
    assert store.consume_login_attempt("e" * 64, NOW + timedelta(minutes=11)) is None


def test_session_lifecycle(store):
    user, _ = store.upsert_google_user(profile(), NOW)
    session = SessionRecord(str(uuid.uuid4()), user.id, "t" * 64, "c" * 43, NOW, NOW, NOW + timedelta(days=30))
    store.create_session(session)
    found = store.get_session("t" * 64)
    assert found is not None and found[1].id == user.id and found[0].revoked_at is None
    store.touch_session(session.id, NOW + timedelta(minutes=5))
    store.revoke_session(session.id, NOW + timedelta(minutes=6))
    assert store.get_session("t" * 64)[0].revoked_at is not None
    assert store.get_session("nope" * 16) is None
    assert store.revoke_user_sessions(user.id, NOW) == 0


def test_promote_writes_an_audit_record_and_the_last_admin_is_protected(store, migrated_engine):
    from sqlalchemy import text

    from app.auth.store import LastAdminError

    user, _ = store.upsert_google_user(profile(), NOW)
    promoted = store.set_role(user.id, "ADMIN", reason="cli_promote")
    assert promoted.role == "ADMIN" and store.count_active_admins() == 1
    with migrated_engine.connect() as connection:
        row = connection.execute(text("SELECT action, target_id, metadata FROM admin_audit_logs")).one()
    assert row.action == "admin.role_changed" and row.target_id == user.id
    assert row.metadata == {"previous_role": "USER", "new_role": "ADMIN", "reason": "cli_promote"}
    with pytest.raises(LastAdminError):
        store.set_role(user.id, "USER", reason="cli_demote")
    second, _ = store.upsert_google_user(profile(sub="sub-2", email="b@example.com"), NOW)
    store.set_role(second.id, "ADMIN", reason="cli_promote")
    assert store.set_role(user.id, "USER", reason="cli_demote").role == "USER"


def test_database_rejects_a_non_lowercase_email_and_unknown_roles(migrated_engine):
    from sqlalchemy import text
    from sqlalchemy.exc import IntegrityError

    with migrated_engine.connect() as connection:
        transaction = connection.begin()
        try:
            for sql in (
                "INSERT INTO users (full_name, email) VALUES ('A', 'Mixed@Example.com')",
                "INSERT INTO users (full_name, email, role) VALUES ('A', 'a@example.com', 'SUPERUSER')",
            ):
                savepoint = connection.begin_nested()
                with pytest.raises(IntegrityError):
                    connection.execute(text(sql))
                savepoint.rollback()
        finally:
            transaction.rollback()
