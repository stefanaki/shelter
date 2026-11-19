"""Keeps entities' last live values in the database and puts them back after a restart."""

import asyncio
import logging
from collections.abc import Mapping

from pydantic import ValidationError
from shelter_core import EntityType

from shelter.db import LastStates, StoredState
from shelter.state import EntityState, State

log = logging.getLogger(__name__)

# Shutdown waits this long at most for the last flush (SQLite may be busy).
_SHUTDOWN_FLUSH = 10.0


class Persister:
    """`types` maps each entity type id the hub knows to its class; values of other types
    are neither saved nor restored."""

    def __init__(
        self,
        state: State,
        rows: LastStates,
        types: Mapping[str, type[EntityType]],
        *,
        interval: float = 30.0,
    ) -> None:
        self._state = state
        self._rows = rows
        self._types = dict(types)
        self._type_ids = {cls: type_id for type_id, cls in types.items()}
        self._interval = interval
        # Saved on the next flush.
        self._dirty: dict[str, EntityState] = {}
        state.on_change(self._changed)

    def _changed(self, entity_id: str, old: EntityState | None, new: EntityState) -> None:
        if new.status == "live":
            self._dirty[entity_id] = new

    async def restore(self) -> int:
        """Put the saved values into the state as `restored`. Returns how many."""
        restored = 0
        for row in await self._rows.load():
            cls = self._types.get(row.type)
            if cls is None:
                continue
            try:
                value = cls.model_validate(row.value)
            except ValidationError:
                log.warning("%s: saved value no longer fits %s; dropped", row.entity_id, row.type)
                continue
            self._state.restore(row.entity_id, value, row.at)
            restored += 1
        return restored

    async def flush(self) -> None:
        """Save what changed since the last flush. On failure the changes stay to save."""
        dirty, self._dirty = self._dirty, {}
        rows: list[StoredState] = []
        for entity_id, state in dirty.items():
            if state.value is None or self._state.get(entity_id) is None:
                continue
            type_id = self._type_ids.get(type(state.value))
            if type_id is None:
                continue
            value = state.value.model_dump(mode="json")
            rows.append(StoredState(entity_id, type_id, value, state.at))
        try:
            await self._rows.save(rows)
        except BaseException:
            # Newer changes that arrived meanwhile win over the ones put back.
            self._dirty = dirty | self._dirty
            raise

    async def run(self) -> None:
        """Flush every `interval`, and once more when cancelled (on shutdown)."""
        try:
            while True:
                await asyncio.sleep(self._interval)
                await self._flush_logged()
        finally:
            try:
                async with asyncio.timeout(_SHUTDOWN_FLUSH):
                    await self._flush_logged()
            except TimeoutError:
                log.error("saving entity states timed out; %d changes lost", len(self._dirty))

    async def _flush_logged(self) -> None:
        try:
            await self.flush()
        except Exception:
            log.exception("saving entity states failed")
