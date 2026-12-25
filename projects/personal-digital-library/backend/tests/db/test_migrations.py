import pytest

from tests.db.conftest import alembic_config


def test_upgrade_creates_the_audit_table_and_indexes(test_database_url):
    from alembic import command
    from sqlalchemy import create_engine, inspect

    cfg = alembic_config(test_database_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    engine = create_engine(test_database_url)
    try:
        inspector = inspect(engine)
        assert "admin_audit_logs" in inspector.get_table_names()
        columns = {c["name"] for c in inspector.get_columns("admin_audit_logs")}
        assert columns == {"id", "actor_user_id", "action", "target_type", "target_id", "metadata", "created_at"}
        indexes = {i["name"] for i in inspector.get_indexes("admin_audit_logs")}
        assert {"ix_admin_audit_logs_created_at", "ix_admin_audit_logs_actor_created"} <= indexes
    finally:
        engine.dispose()


def test_identity_tables_exist_with_the_expected_constraints(test_database_url):
    from alembic import command
    from sqlalchemy import create_engine, inspect

    command.upgrade(alembic_config(test_database_url), "head")
    engine = create_engine(test_database_url)
    try:
        inspector = inspect(engine)
        assert {"users", "auth_identities", "user_sessions", "oauth_login_attempts"} <= set(inspector.get_table_names())
        unique = {tuple(u["column_names"]) for u in inspector.get_unique_constraints("auth_identities")}
        assert ("provider", "subject") in unique  # one account per Google subject
        assert ("token_hash",) in {tuple(u["column_names"]) for u in inspector.get_unique_constraints("user_sessions")}
        assert any(fk["referred_table"] == "users" for fk in inspector.get_foreign_keys("admin_audit_logs"))
    finally:
        engine.dispose()


def test_migrations_are_reversible_and_repeatable(test_database_url):
    from alembic import command
    from sqlalchemy import create_engine, inspect

    cfg = alembic_config(test_database_url)
    for _ in range(2):
        command.downgrade(cfg, "base")
        engine = create_engine(test_database_url)
        try:
            assert not {"admin_audit_logs", "users", "user_sessions"} & set(inspect(engine).get_table_names())
        finally:
            engine.dispose()
        command.upgrade(cfg, "head")


def test_models_match_the_migration(test_database_url):
    """Autogenerate must find nothing to do: the ORM models and the migration agree."""
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from sqlalchemy import create_engine

    from alembic import command
    from app.models import Base

    command.upgrade(alembic_config(test_database_url), "head")
    engine = create_engine(test_database_url)
    try:
        with engine.connect() as connection:
            diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
        assert diff == [], f"Models and migrations differ: {diff}"
    finally:
        engine.dispose()


@pytest.mark.parametrize("bad", ["sqlite:///x.db", "mysql://u:p@h/d"])
def test_migration_env_refuses_non_postgres_urls(bad):
    pytest.importorskip("alembic")
    from alembic import command

    with pytest.raises(SystemExit):
        command.upgrade(alembic_config(bad), "head")
