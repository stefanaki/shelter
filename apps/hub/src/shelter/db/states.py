"""Entities' last live values in the database."""

from collections.abc import Iterable
from dataclasses import dataclass

from pydantic import JsonValue
from sqlalchemy import delete as sql_delete
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from shelter.db.database import Database
from shelter.db.tables import LastStateRow


@dataclass(frozen=True, slots=True)
class StoredState:
    entity_id: str
    name: str
    # Most specific first: the first parses `value` back.
    types: tuple[str, ...]
    # The plugin's default, before the owner's override.
    guests: bool
    value: dict[str, JsonValue]
    at: float


class LastStates:
    def __init__(self, db: Database) -> None:
        self._db = db

    async def load(self) -> list[StoredState]:
        async with self._db.reading() as session:
            rows = await session.scalars(select(LastStateRow))
            return [
                StoredState(r.entity_id, r.name, tuple(r.types), r.guests, r.value, r.at)
                for r in rows
            ]

    async def save(self, states: Iterable[StoredState], *, delete: Iterable[str] = ()) -> None:
        """Insert or replace `states`, and delete the states of the entity ids in `delete`,
        in one transaction."""
        batch = [
            {
                "entity_id": s.entity_id,
                "name": s.name,
                "types": list(s.types),
                "guests": s.guests,
                "value": s.value,
                "at": s.at,
            }
            for s in states
        ]
        gone = list(delete)
        if not batch and not gone:
            return
        stmt = insert(LastStateRow)
        stmt = stmt.on_conflict_do_update(
            index_elements=[LastStateRow.entity_id],
            set_={
                "name": stmt.excluded.name,
                "types": stmt.excluded.types,
                "guests": stmt.excluded.guests,
                "value": stmt.excluded.value,
                "at": stmt.excluded.at,
            },
        )
        async with self._db.writing() as session:
            if gone:
                await session.execute(
                    sql_delete(LastStateRow).where(LastStateRow.entity_id.in_(gone))
                )
            if batch:
                await session.execute(stmt, batch)
