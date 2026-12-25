"""Alembic environment. Run migrations as the OWNER role (`pdl_owner`), not the application role:

    PDL_MIGRATION_DATABASE_URL=postgresql://pdl_owner:...@localhost/pdl_dev alembic upgrade head

If PDL_MIGRATION_DATABASE_URL is not set, PDL_DATABASE_URL is used (fine for a throw-away dev database).
"""

from __future__ import annotations

import os
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, pool

from app.config import ConfigError, normalise_database_url
from app.env_file import load_env_file
from app.models import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata

load_env_file(Path(__file__).resolve().parents[2] / ".env")


def _database_url() -> str:
    explicit = config.attributes.get("url")  # tests pass the URL programmatically
    raw = explicit or os.environ.get("PDL_MIGRATION_DATABASE_URL") or os.environ.get("PDL_DATABASE_URL")
    try:
        url = normalise_database_url("migration database URL", raw)
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc
    if url is None:
        raise SystemExit(
            "No database configured. Set PDL_MIGRATION_DATABASE_URL (or PDL_DATABASE_URL) in .env "
            "- see docs/SETUP_POSTGRESQL.md."
        )
    return url


def run_migrations_offline() -> None:
    context.configure(url=_database_url(), target_metadata=target_metadata, literal_binds=True, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_database_url(), poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
