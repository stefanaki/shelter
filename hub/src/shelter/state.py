"""The state store: every entity's current value and status, and who hears of a change."""

import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Literal, Never, cast

from pydantic import BaseModel, SerializeAsAny, ValidationError
from shelter_core import Entity, EntityType, PluginContractError, Ref, Step

log = logging.getLogger(__name__)

# `restored`: the last known value from the DB, not yet confirmed by the plugin.
type Status = Literal["live", "offline", "restored"]


@dataclass(frozen=True, slots=True)
class EntityState:
    id: str
    value: EntityType | None
    status: Status
    at: float
    # The `state` message body, encoded once per change for every client.
    encoded: str = field(repr=False, compare=False)


type Listener = Callable[[str, EntityState | None, EntityState], None]


class _Message(BaseModel):
    id: str
    value: SerializeAsAny[EntityType] | None
    status: Status
    at: float


class State:
    """Values by entity id. Listeners run synchronously on every change, so they must be
    cheap; one that raises is logged and the others still run."""

    def __init__(self, clock: Callable[[], float]) -> None:
        self._clock = clock
        self._states: dict[str, EntityState] = {}
        self._listeners: list[Listener] = []

    def get(self, entity_id: str) -> EntityState | None:
        return self._states.get(entity_id)

    def on_change(self, listener: Listener) -> Callable[[], None]:
        """Call `listener(entity_id, old, new)` on every change. Returns the remover."""
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    def set(self, entity_id: str, value: EntityType) -> None:
        """A value from the plugin: live. An equal live value changes nothing."""
        old = self._states.get(entity_id)
        if old is None or old.status != "live" or old.value != value:
            self._put(entity_id, value, "live", self._clock())

    def update(self, entity_id: str, changes: Mapping[str, object]) -> None:
        """Merge `changes` into the current value; the result is validated and live, also
        when the value was `restored`."""
        old = self._states.get(entity_id)
        if old is None or old.value is None:
            raise PluginContractError(f"{entity_id}: no value to update")
        try:
            value = type(old.value).model_validate(old.value.model_dump() | dict(changes))
        except ValidationError as err:
            raise PluginContractError(f"{entity_id}: {err}") from None
        self.set(entity_id, value)

    def offline(self, entity_id: str) -> None:
        """The entity is unreachable. Its last value stays."""
        old = self._states.get(entity_id)
        if old is None or old.status != "offline":
            self._put(entity_id, old.value if old else None, "offline", self._clock())

    def restore(self, entity_id: str, value: EntityType, at: float) -> None:
        """The last known value from the DB, unless the plugin has reported already."""
        if entity_id not in self._states:
            self._put(entity_id, value, "restored", at)

    def forget(self, entity_id: str) -> None:
        """Drop a removed entity. Clients learn of it from its connection's slice."""
        self._states.pop(entity_id, None)

    def forget_connection(self, connection: str) -> None:
        """Drop every entity of a removed connection, restored ones included."""
        prefix = f"{connection}."
        for entity_id in [e for e in self._states if e.startswith(prefix)]:
            del self._states[entity_id]

    def capture(self, entity: Entity) -> Step | None:
        """A step that puts `entity` back as it is now, if its type has one."""
        current = self._states.get(entity.id)
        if current is None or current.value is None:
            return None
        # Each type narrows `capture` to its own `Ref`; the entity is of that type.
        return current.value.capture(cast(Ref[Never], Ref(entity)))

    def _put(self, entity_id: str, value: EntityType | None, status: Status, at: float) -> None:
        message = _Message(id=entity_id, value=value, status=status, at=at)
        new = EntityState(entity_id, value, status, at, encoded=message.model_dump_json())
        old = self._states.get(entity_id)
        self._states[entity_id] = new
        for listener in list(self._listeners):
            try:
                listener(entity_id, old, new)
            except Exception:
                log.exception("state listener failed on %s", entity_id)
