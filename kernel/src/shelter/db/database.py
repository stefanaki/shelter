"""The hub database: SQLite in WAL mode, private to the user, migrated when opened."""

import asyncio
import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config as AlembicConfig
from shelter_core import OperationTimeout
from sqlalchemy import event
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry

from shelter.files import private_dir

MIGRATIONS = Path(__file__).parent / "migrations"
TIMEOUT = 10.0


def migrate(path: Path) -> None:
    """Bring the schema up to date. Blocking."""
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS))
    config.set_main_option("sqlalchemy.url", f"sqlite:///{path}")
    command.upgrade(config, "head")


def _prepare(path: Path) -> None:
    """Make the file private (0600; a new directory 0700), then migrate it."""
    private_dir(path.parent)
    # Created before SQLite opens it, so no other user can ever read it.
    os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
    path.chmod(0o600)
    migrate(path)


def _pragmas(connection: DBAPIConnection, _: ConnectionPoolEntry) -> None:
    cursor = connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.close()


class Database:
    """Built without I/O; `prepare` creates and migrates the file before first use. Each
    `reading` or `writing` block is bounded by `timeout` seconds."""

    def __init__(self, path: Path, timeout: float = TIMEOUT) -> None:
        self._path = path
        self._timeout = timeout
        self._engine = create_async_engine(
            f"sqlite+aiosqlite:///{path}",
            # SQLite waits for a lock a little longer than the bound, so a caller sees the
            # bound's error and the waiting thread ends soon after it.
            connect_args={"timeout": timeout + 1.0},
        )
        event.listen(self._engine.sync_engine, "connect", _pragmas)
        self._sessions = async_sessionmaker(self._engine, expire_on_commit=False)

    @classmethod
    async def open(cls, path: Path) -> "Database":
        db = cls(path)
        await db.prepare()
        return db

    async def prepare(self) -> None:
        """Create the file if needed, make it private and migrate it."""
        await asyncio.to_thread(_prepare, self._path)

    @asynccontextmanager
    async def reading(self) -> AsyncGenerator[AsyncSession]:
        async with self._bounded(), self._sessions() as session:
            yield session

    @asynccontextmanager
    async def writing(self) -> AsyncGenerator[AsyncSession]:
        """A session in a transaction, committed when the block ends without an error."""
        async with self._bounded(), self._sessions.begin() as session:
            yield session

    @asynccontextmanager
    async def _bounded(self) -> AsyncGenerator[None]:
        try:
            async with asyncio.timeout(self._timeout):
                yield
        except TimeoutError:
            raise OperationTimeout(f"the database did not answer in {self._timeout:g} s") from None

    async def close(self) -> None:
        await self._engine.dispose()
