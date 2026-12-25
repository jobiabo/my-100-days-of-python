"""Fixtures for tests that need a real PostgreSQL. They are SKIPPED (not failed) when
PDL_TEST_DATABASE_URL is not set, so the rest of the suite runs anywhere.

SAFETY: these tests run `alembic downgrade base`, which drops every table. The database name must
therefore end in `_test` or the tests refuse to run.
"""

from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest

BACKEND = Path(__file__).resolve().parents[2]


def alembic_config(url: str):
    from alembic.config import Config as AlembicConfig

    cfg = AlembicConfig(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    cfg.attributes["url"] = url
    return cfg


@pytest.fixture(scope="session")
def test_database_url() -> str:
    raw = os.environ.get("PDL_TEST_DATABASE_URL")
    if not raw:
        if os.environ.get("PDL_REQUIRE_DB_TESTS")=="1": pytest.fail("PDL_TEST_DATABASE_URL required for release checks.")
        pytest.skip("PDL_TEST_DATABASE_URL is not set; database tests skipped (see docs/SETUP_POSTGRESQL.md)")
    for module in ("sqlalchemy", "alembic", "psycopg"):
        pytest.importorskip(module)
    from app.config import normalise_database_url

    url = normalise_database_url("PDL_TEST_DATABASE_URL", raw)
    assert url is not None
    name = urlsplit(url).path.strip("/")
    if not name.endswith("_test"):
        pytest.fail(f"Refusing to run: PDL_TEST_DATABASE_URL must point at a database whose name ends in '_test' (got {name!r}).")
    return url


@pytest.fixture(scope="session")
def migrated_engine(test_database_url):
    from alembic import command
    from sqlalchemy import create_engine

    cfg = alembic_config(test_database_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    engine = create_engine(test_database_url)
    yield engine
    engine.dispose()


@pytest.fixture()
def db_session(migrated_engine):
    """A session whose work is always rolled back, so tests never see each other's rows."""
    from sqlalchemy.orm import Session

    connection = migrated_engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()
