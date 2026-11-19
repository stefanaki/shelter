"""The hub database: SQLite in WAL mode, private to the user, migrated when opened."""

import asyncio
import os
from pathlib import Path

from alembic import command
from alembic.config import Config as AlembicConfig
from sqlalchemy import event
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import ConnectionPoolEntry

MIGRATIONS = Path(__file__).parent / "migrations"


def migrate(path: Path) -> None:
    """Bring the schema up to date. Blocking."""
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS))
    config.set_main_option("sqlalchemy.url", f"sqlite:///{path}")
    command.upgrade(config, "head")


def _prepare(path: Path) -> None:
    """Make the file private (0600; a new directory 0700), then migrate it."""
    if not path.parent.exists():
        path.parent.mkdir(parents=True)
        # mkdir's mode is masked by the umask; an existing directory is the person's choice.
        path.parent.chmod(0o700)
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
    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine
        self.session: async_sessionmaker[AsyncSession] = async_sessionmaker(
            engine, expire_on_commit=False
        )

    @classmethod
    async def open(cls, path: Path) -> "Database":
        """Create the file if needed, make it private and migrate it."""
        await asyncio.to_thread(_prepare, path)
        engine = create_async_engine(f"sqlite+aiosqlite:///{path}")
        event.listen(engine.sync_engine, "connect", _pragmas)
        return cls(engine)

    async def close(self) -> None:
        await self._engine.dispose()
