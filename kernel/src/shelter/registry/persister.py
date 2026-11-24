"""Keeps entities' last live values in the database and puts them back after a restart."""

import asyncio
import logging
from collections.abc import Mapping

from pydantic import ValidationError
from shelter_core import (
    Change,
    Entity,
    EntityAdded,
    EntityRemoved,
    EntityState,
    State,
    StateChanged,
)

from shelter.db import LastStates, StoredState
from shelter.registry.registry import EntityRecord, Registry

log = logging.getLogger(__name__)

# Shutdown waits this long at most for the last flush (SQLite may be busy).
_SHUTDOWN_FLUSH = 10.0


class Persister:
    """`types` maps each entity type id the hub knows to its class; a saved value whose type
    is not among them is not restored."""

    def __init__(
        self,
        registry: Registry,
        rows: LastStates,
        types: Mapping[str, type[Entity[State]]],
        *,
        interval: float = 30.0,
    ) -> None:
        self._registry = registry
        self._rows = rows
        self._types = dict(types)
        self._interval = interval
        # Saved on the next flush.
        self._dirty: dict[str, EntityState] = {}
        # Entities that left. Their saved values go once the registry has forgotten them; a
        # disabled connection's hidden entities keep theirs.
        self._removed: set[str] = set()
        registry.watch(self._changed)

    def _changed(self, change: Change) -> None:
        if isinstance(change, StateChanged) and change.new.status == "live":
            self._dirty[change.entity] = change.new
        elif isinstance(change, EntityRemoved):
            self._removed.add(change.entity)
        elif isinstance(change, EntityAdded):
            self._removed.discard(change.entity)

    async def restore(self) -> int:
        """Put the saved values into the registry as `restored`. Returns how many."""
        restored = 0
        for row in await self._rows.load():
            cls = self._types.get(row.types[0])
            if cls is None:
                continue
            try:
                value = cls.state_model.model_validate(row.value)
            except ValidationError:
                log.warning(
                    "%s: saved value no longer fits %s; dropped", row.entity_id, cls.type_id
                )
                continue
            record = EntityRecord(row.entity_id, row.name, cls.types, row.guests)
            self._registry.restore(record, value, row.at)
            restored += 1
        return restored

    async def flush(self) -> None:
        """Save what changed since the last flush, and delete the values of entities that
        left. On failure the changes stay to save."""
        dirty, self._dirty = self._dirty, {}
        removed = {e for e in self._removed if self._registry.record(e) is None}
        self._removed -= removed
        rows: list[StoredState] = []
        for entity_id, state in dirty.items():
            record = self._registry.record(entity_id)
            if record is None or state.value is None:
                continue
            value = state.value.model_dump(mode="json")
            rows.append(
                StoredState(entity_id, record.name, record.types, record.guests, value, state.at)
            )
        try:
            await self._rows.save(rows, delete=removed)
        except BaseException:
            # Newer changes that arrived meanwhile win over the ones put back.
            self._dirty = dirty | self._dirty
            self._removed |= {e for e in removed if self._registry.record(e) is None}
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
