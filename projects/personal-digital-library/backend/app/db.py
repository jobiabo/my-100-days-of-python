"""PostgreSQL access. SQLAlchemy is imported lazily so the API still starts (without a database)
when no `PDL_DATABASE_URL` is configured."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import TYPE_CHECKING, Any

from flask import Flask, current_app

from .config import Config

if TYPE_CHECKING:  # pragma: no cover
    from sqlalchemy.orm import Session

EXTENSION_KEY = "pdl_db"
CONNECT_TIMEOUT_SECONDS = 3


class Database:
    def __init__(self, url: str, *, pool_size:int=5, max_overflow:int=10, pool_timeout:int=30) -> None:
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker

        self.engine = create_engine(
            url,
            hide_parameters=True,  # private annotation/account values must not appear in SQL errors
            pool_pre_ping=True,  # drop dead connections instead of failing a request
            pool_size=pool_size,
            max_overflow=max_overflow,
            pool_timeout=pool_timeout,
            connect_args={"connect_timeout": CONNECT_TIMEOUT_SECONDS},
        )
        self._sessions = sessionmaker(self.engine, expire_on_commit=False)

    @contextmanager
    def session(self) -> Iterator[Session]:
        """One unit of work: commits on success, rolls back on any error, always closes."""
        session = self._sessions()
        try:
            yield session
            session.commit()
        except BaseException:
            session.rollback()
            raise
        finally:
            session.close()

    def ping(self) -> bool:
        """True if the database answers. Never raises and never exposes connection details."""
        from sqlalchemy import text

        try:
            with self.engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return True
        except Exception:  # noqa: BLE001 - any failure simply means "unavailable"
            return False

    def dispose(self) -> None:
        self.engine.dispose()


def init_db(app: Flask, config: Config) -> Database | None:
    if not config.database_url:
        return None
    database = Database(config.database_url,pool_size=config.db_pool_size,max_overflow=config.db_max_overflow,pool_timeout=config.db_pool_timeout)
    app.extensions[EXTENSION_KEY] = database
    return database


def get_db(app: Flask | None = None) -> Database | None:
    target: Any = app if app is not None else current_app
    return target.extensions.get(EXTENSION_KEY)
