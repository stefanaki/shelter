"""Entities' last live values in the database."""

from collections.abc import Iterable
from dataclasses import dataclass

from pydantic import JsonValue
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from shelter.db.database import Database
from shelter.db.tables import LastStateRow


@dataclass(frozen=True, slots=True)
class StoredState:
    entity_id: str
    # Most specific first: the first parses `value` back.
    types: tuple[str, ...]
    value: dict[str, JsonValue]
    at: float


class LastStates:
    def __init__(self, db: Database) -> None:
        self._db = db

    async def load(self) -> list[StoredState]:
        async with self._db.reading() as session:
            rows = await session.scalars(select(LastStateRow))
            return [StoredState(r.entity_id, tuple(r.types), r.value, r.at) for r in rows]

    async def save(self, states: Iterable[StoredState]) -> None:
        """Insert or replace, in one transaction."""
        batch = [
            {"entity_id": s.entity_id, "types": list(s.types), "value": s.value, "at": s.at}
            for s in states
        ]
        if not batch:
            return
        stmt = insert(LastStateRow)
        stmt = stmt.on_conflict_do_update(
            index_elements=[LastStateRow.entity_id],
            set_={
                "types": stmt.excluded.types,
                "value": stmt.excluded.value,
                "at": stmt.excluded.at,
            },
        )
        async with self._db.writing() as session:
            await session.execute(stmt, batch)
