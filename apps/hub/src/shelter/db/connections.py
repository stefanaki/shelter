from collections.abc import Callable
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import NotFound
from sqlalchemy import delete, select, update

from shelter.db.database import Database
from shelter.db.tables import ConnectionKVRow, ConnectionRow, LastStateRow, RecordRow


@dataclass(frozen=True, slots=True)
class StoredConnection:
    id: str
    plugin: str
    enabled: bool
    # As `Settings.stored()` gives them: secrets in clear.
    settings: dict[str, JsonValue]
    # Local entity id -> the owner's guest visibility override.
    guests: dict[str, bool]
    # The name the owner gave it; None names it after its plugin and its id.
    name: str | None = None


class ConnectionRows:
    def __init__(self, db: Database, clock: Callable[[], float]) -> None:
        self._db = db
        self._clock = clock

    async def load(self) -> dict[str, StoredConnection]:
        async with self._db.reading() as session:
            rows = await session.scalars(
                select(ConnectionRow).order_by(ConnectionRow.created_at, ConnectionRow.id)
            )
            return {row.id: _stored(row) for row in rows}

    async def get(self, connection: str) -> StoredConnection | None:
        async with self._db.reading() as session:
            row = await session.get(ConnectionRow, connection)
            return None if row is None else _stored(row)

    async def add(self, connection: StoredConnection) -> None:
        now = self._clock()
        async with self._db.writing() as session:
            session.add(
                ConnectionRow(
                    id=connection.id,
                    plugin=connection.plugin,
                    enabled=connection.enabled,
                    settings=connection.settings,
                    guests=connection.guests,
                    name=connection.name,
                    created_at=now,
                    updated_at=now,
                )
            )

    async def save_settings(self, connection: str, settings: dict[str, JsonValue]) -> None:
        await self._update(connection, settings=settings)

    async def set_enabled(self, connection: str, enabled: bool) -> None:
        await self._update(connection, enabled=enabled)

    async def set_guests(self, connection: str, guests: dict[str, bool]) -> None:
        await self._update(connection, guests=guests)

    async def set_name(self, connection: str, name: str | None) -> None:
        await self._update(connection, name=name)

    async def remove(self, connection: str) -> None:
        async with self._db.writing() as session:
            await session.execute(delete(ConnectionRow).where(ConnectionRow.id == connection))
            await session.execute(
                delete(ConnectionKVRow).where(ConnectionKVRow.connection_id == connection)
            )
            await session.execute(delete(RecordRow).where(RecordRow.connection_id == connection))
            await session.execute(
                delete(LastStateRow).where(
                    LastStateRow.entity_id.startswith(f"{connection}.", autoescape=True)
                )
            )

    async def _update(self, connection: str, **values: object) -> None:
        async with self._db.writing() as session:
            if await session.get(ConnectionRow, connection) is None:
                raise NotFound(f"no stored connection {connection!r}")
            await session.execute(
                update(ConnectionRow)
                .where(ConnectionRow.id == connection)
                .values(**values, updated_at=self._clock())
            )


def _stored(row: ConnectionRow) -> StoredConnection:
    return StoredConnection(row.id, row.plugin, row.enabled, row.settings, row.guests, row.name)
