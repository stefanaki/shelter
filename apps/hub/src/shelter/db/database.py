import asyncio
import os
import sqlite3
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config as AlembicConfig
from shelter_core import OperationTimeout
from sqlalchemy import event
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry

from shelter.files import private_dir

MIGRATIONS = Path(__file__).parent / "migrations"
TIMEOUT = 10.0


def _migrate(path: Path) -> None:
    """Blocking."""
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS))
    config.set_main_option("sqlalchemy.url", f"sqlite:///{path}")
    command.upgrade(config, "head")


def _prepare(path: Path) -> None:
    private_dir(path.parent)
    # Created before SQLite opens it, so no other user can ever read it.
    os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
    path.chmod(0o600)
    _migrate(path)


def _pragmas(connection: DBAPIConnection, _: ConnectionPoolEntry) -> None:
    cursor = connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.close()


def _busy(err: OperationalError) -> bool:
    # The extended result codes (SQLITE_BUSY_SNAPSHOT, …) keep the primary code in the low byte.
    return (
        isinstance(err.orig, sqlite3.OperationalError)
        and err.orig.sqlite_errorcode & 0xFF == sqlite3.SQLITE_BUSY
    )


class Database:
    """Built without I/O; `prepare` creates and migrates the file before first use.

    A `reading` or `writing` block that waits `timeout` seconds raises `OperationTimeout`:
    SQLite bounds a wait for its lock, and `asyncio.timeout` a wait in Python. Neither stops
    a statement SQLite is running; its caller waits for it to end."""

    def __init__(self, path: Path, timeout: float = TIMEOUT) -> None:
        self._path = path
        self._timeout = timeout
        self._engine = create_async_engine(
            f"sqlite+aiosqlite:///{path}",
            # A cancelled call's rollback queues behind its statement in aiosqlite's thread,
            # so the statement itself must give up on a lock within the bound.
            connect_args={"timeout": timeout},
        )
        event.listen(self._engine.sync_engine, "connect", _pragmas)
        self._sessions = async_sessionmaker(self._engine, expire_on_commit=False)
        # SQLite WAL allows one writer at a time; serializing writers in Python avoids
        # SQLITE_BUSY_SNAPSHOT when two deferred transactions upgrade from read to write.
        self._write_lock = asyncio.Lock()

    @classmethod
    async def open(cls, path: Path) -> "Database":
        db = cls(path)
        await db.prepare()
        return db

    async def prepare(self) -> None:
        await asyncio.to_thread(_prepare, self._path)

    @asynccontextmanager
    async def reading(self) -> AsyncGenerator[AsyncSession]:
        async with self._bounded(), self._sessions() as session:
            yield session

    @asynccontextmanager
    async def writing(self) -> AsyncGenerator[AsyncSession]:
        async with self._bounded(), self._write_lock, self._sessions.begin() as session:
            yield session

    @asynccontextmanager
    async def _bounded(self) -> AsyncGenerator[None]:
        try:
            async with asyncio.timeout(self._timeout):
                yield
        except TimeoutError:
            raise self._timed_out() from None
        except OperationalError as err:
            if _busy(err):
                raise self._timed_out() from None
            raise

    def _timed_out(self) -> OperationTimeout:
        return OperationTimeout(f"the database did not answer in {self._timeout:g} s")

    async def close(self) -> None:
        await self._engine.dispose()
