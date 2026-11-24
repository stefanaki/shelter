"""The functions to call on a change, indexed by entity and by type."""

import logging
from collections.abc import Callable
from dataclasses import dataclass

from shelter_core import Change, Watcher

log = logging.getLogger(__name__)


# Compared by identity, so one function watched twice is two entries.
@dataclass(frozen=True, slots=True, eq=False)
class _Entry:
    watcher: Watcher
    # Watching one entity of a type: the type is checked when the change comes.
    type: str | None


class Watchers:
    """A watcher that raises is logged, and the others still run."""

    def __init__(self) -> None:
        self._all: list[_Entry] = []
        self._by_type: dict[str, list[_Entry]] = {}
        self._by_entity: dict[str, list[_Entry]] = {}

    def add(
        self, watcher: Watcher, *, type: str | None = None, entity: str | None = None
    ) -> Callable[[], None]:
        """Returns the remover."""
        entry = _Entry(watcher, type)
        if entity is not None:
            bucket = self._by_entity.setdefault(entity, [])
        elif type is not None:
            bucket = self._by_type.setdefault(type, [])
        else:
            bucket = self._all
        bucket.append(entry)

        def remove() -> None:
            if entry in bucket:
                bucket.remove(entry)

        return remove

    def notify(self, change: Change, types: tuple[str, ...]) -> None:
        """`types` are the type ids of the changed entity."""
        entries = [
            *self._by_entity.get(change.entity, ()),
            *(entry for type in types for entry in self._by_type.get(type, ())),
            *self._all,
        ]
        for entry in entries:
            if entry.type is not None and entry.type not in types:
                continue
            try:
                entry.watcher(change)
            except Exception:
                log.exception("a watcher failed on %s", change.entity)
