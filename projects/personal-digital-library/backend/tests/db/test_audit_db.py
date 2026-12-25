import pytest


def test_record_stores_a_sanitised_row(db_session):
    from app.audit import record
    from app.models import AdminAuditLog, User

    admin = User(full_name="Admin", email="admin@example.com", role="ADMIN")
    db_session.add(admin)
    db_session.flush()
    actor = admin.id
    row = record(
        db_session,
        actor_user_id=actor,
        action="book.published",
        target_type="book",
        target_id="b-1",
        metadata={"title": "Clean Code", "password": "hunter2", "version": 2},
    )
    db_session.flush()
    stored = db_session.get(AdminAuditLog, row.id)
    assert stored.actor_user_id == actor
    assert stored.details == {"title": "Clean Code", "version": 2}
    assert stored.created_at is not None


def test_audit_actor_must_be_a_real_user(db_session):
    import uuid

    from sqlalchemy import text
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        db_session.execute(
            text("INSERT INTO admin_audit_logs (actor_user_id, action) VALUES (:a, 'x.y')"), {"a": uuid.uuid4()}
        )


def test_invalid_action_names_are_rejected_before_reaching_the_database(db_session):
    from app.audit import record

    with pytest.raises(ValueError):
        record(db_session, actor_user_id=None, action="Not Valid")


def test_database_rejects_an_empty_action(db_session):
    from sqlalchemy import text
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        db_session.execute(text("INSERT INTO admin_audit_logs (action) VALUES ('')"))


def test_application_role_can_append_but_not_alter_the_audit_log(migrated_engine):
    """Needs the roles from scripts/db/setup.sql; skipped if they have not been created."""
    from sqlalchemy import text
    from sqlalchemy.exc import ProgrammingError

    with migrated_engine.connect() as connection:
        if connection.execute(text("SELECT 1 FROM pg_roles WHERE rolname = 'pdl_app'")).scalar() is None:
            import os
            if os.environ.get("PDL_REQUIRE_DB_TESTS")=="1": pytest.fail("Create the pdl_app role (scripts/db/setup.sql)")
            pytest.skip("role pdl_app does not exist (run scripts/db/setup.sql)")
        connection.commit()
        transaction = connection.begin()
        try:
            connection.execute(text("INSERT INTO admin_audit_logs (action) VALUES ('test.seed')"))
            connection.execute(text("SET LOCAL ROLE pdl_app"))
            connection.execute(text("INSERT INTO admin_audit_logs (action) VALUES ('test.append_allowed')"))
            assert connection.execute(text("SELECT count(*) FROM admin_audit_logs")).scalar() >= 2
            savepoint = connection.begin_nested()
            with pytest.raises(ProgrammingError):
                connection.execute(text("UPDATE admin_audit_logs SET action = 'tampered'"))
            savepoint.rollback()
            savepoint = connection.begin_nested()
            with pytest.raises(ProgrammingError):
                connection.execute(text("DELETE FROM admin_audit_logs"))
            savepoint.rollback()
        finally:
            transaction.rollback()


def test_readiness_reports_ok_with_a_real_database(test_database_url):
    from app import create_app
    from app.config import Config

    app = create_app(Config(env="testing", database_url=test_database_url))
    try:
        res = app.test_client().get("/api/health/ready")
    finally:
        app.extensions["pdl_db"].dispose()
    assert res.status_code == 200
    assert res.get_json()["database"] == "ok"
