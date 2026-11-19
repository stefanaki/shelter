"""Connections' key-value storage (their `store`) in the database."""

from pydantic import JsonValue
from shelter_core import Store
from sqlalchemy import delete, select
from sqlalchemy.dialects.sqlite import insert

from shelter.db.database import Database
from shelter.db.tables import ConnectionKVRow


class ConnectionKV:
    def __init__(self, db: Database) -> None:
        self._db = db

    def store(self, connection: str) -> Store:
        return _Store(self._db, connection)


class _Store:
    def __init__(self, db: Database, connection: str) -> None:
        self._db = db
        self._connection = connection

    async def get(self, key: str) -> JsonValue:
        """The value, or `None` when the key is not set."""
        async with self._db.session() as session:
            return await session.scalar(
                select(ConnectionKVRow.value).where(
                    ConnectionKVRow.connection_id == self._connection, ConnectionKVRow.key == key
                )
            )

    async def set(self, key: str, value: JsonValue) -> None:
        stmt = insert(ConnectionKVRow).values(connection_id=self._connection, key=key, value=value)
        stmt = stmt.on_conflict_do_update(
            index_elements=[ConnectionKVRow.connection_id, ConnectionKVRow.key],
            set_={"value": stmt.excluded.value},
        )
        async with self._db.session.begin() as session:
            await session.execute(stmt)

    async def delete(self, key: str) -> None:
        async with self._db.session.begin() as session:
            await session.execute(
                delete(ConnectionKVRow).where(
                    ConnectionKVRow.connection_id == self._connection, ConnectionKVRow.key == key
                )
            )
