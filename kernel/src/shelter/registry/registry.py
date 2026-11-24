"""The registry (§5.2): every entity the hub knows, its state, and who hears of a change."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, JsonValue
from shelter_core import (
    Entity,
    EntityAdded,
    EntityInfo,
    EntityRemoved,
    EntityStatus,
    Event,
    EventEmitted,
    PluginContractError,
    ReportedStatus,
    State,
    StateChanged,
    Watcher,
)
from shelter_core import EntityState as CoreEntityState

from shelter.registry.watchers import Watchers


@dataclass(frozen=True, slots=True)
class EntityState(CoreEntityState):
    # The `state` message, encoded once per change for every client.
    encoded: str = field(repr=False, compare=False)


class StateMessage(BaseModel):
    """The wire's `state` message (§5.4)."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="forbid")

    type: Literal["state"] = "state"
    id: str
    value: dict[str, JsonValue] | None
    status: EntityStatus
    at: float


@dataclass(frozen=True, slots=True)
class EntityRecord:
    """An entity as the registry knows it, besides its state. `types` are its type ids, most
    specific first; `guests` is the plugin's default, before the owner's override."""

    id: str
    name: str
    types: tuple[str, ...]
    guests: bool

    @property
    def connection(self) -> str:
        return self.id.rpartition(".")[0]

    @property
    def local_id(self) -> str:
        return self.id.rpartition(".")[2]


class Registry:
    """Entities by id with their state, the objects of running connections, and the watchers.

    An entity stays known while its connection is down: restored from the database, or
    offline since its connection stopped. Watchers run on every change, so they must be
    cheap."""

    def __init__(self, clock: Callable[[], float]) -> None:
        self._clock = clock
        self._records: dict[str, EntityRecord] = {}
        self._held: dict[str, Entity[State]] = {}
        self._states: dict[str, EntityState] = {}
        # Connection -> local id -> the owner's guest visibility.
        self._overrides: dict[str, dict[str, bool]] = {}
        self._watchers = Watchers()

    def state(self, entity_id: str) -> EntityState | None:
        return self._states.get(entity_id)

    def record(self, entity_id: str) -> EntityRecord | None:
        return self._records.get(entity_id)

    def entity(self, entity_id: str) -> Entity[State] | None:
        """The object of a running connection; None while its connection is down."""
        return self._held.get(entity_id)

    def entities(self, type: str | None = None) -> list[EntityInfo]:
        """Every known entity, or those with the type id `type`."""
        return [
            self._info(record)
            for record in self._records.values()
            if type is None or type in record.types
        ]

    def watch(
        self, watcher: Watcher, *, type: str | None = None, entity: str | None = None
    ) -> Callable[[], None]:
        """Call `watcher` on each change of an entity with the type id `type`, of the entity
        `entity` (with both: if it is of that type), or of any entity. Returns the remover."""
        return self._watchers.add(watcher, type=type, entity=entity)

    def add(self, connection: str, entity: Entity[State]) -> None:
        """A running connection's entity. It starts from the state the registry knows."""
        entity_id = f"{connection}.{entity.local_id}"
        if entity_id in self._held:
            raise PluginContractError(f"{connection}: it has an entity {entity.local_id!r}")
        record = EntityRecord(entity_id, entity.name, entity.types, entity.guests)
        self._records[entity_id] = record
        last = self._states.get(entity_id)
        if last is not None and not isinstance(last.value, entity.state_model | None):
            # Its type changed since; the plugin sets a state of the new one.
            del self._states[entity_id]
            last = None
        self._held[entity_id] = entity
        self._watchers.notify(EntityAdded(entity_id), record.types)
        try:
            entity.attach(connection, self, restored=None if last is None else last.value)
        except PluginContractError:
            # The object belongs to another connection: leave it attached there.
            del self._held[entity_id]
            self._forget(entity_id)
            raise

    def remove(self, entity_id: str) -> None:
        """Its connection removed it."""
        entity = self._held.pop(entity_id, None)
        if entity is not None:
            entity.detach()
        self._forget(entity_id)

    def stopped(self, connection: str) -> None:
        """Its entities stay known, offline, until it starts again."""
        for entity_id in self._of(connection):
            entity = self._held.pop(entity_id, None)
            if entity is not None:
                entity.detach()
                last = self._states.get(entity_id)
                self._set(entity_id, None if last is None else last.value, "offline")

    def started(self, connection: str) -> None:
        """Its start is complete: the entities of earlier runs that it did not add again
        leave."""
        for entity_id in self._of(connection):
            if entity_id not in self._held:
                self._forget(entity_id)

    def forget(self, connection: str) -> None:
        """The connection is removed: every entity of it leaves, restored ones too."""
        for entity_id in self._of(connection):
            self.remove(entity_id)
        self._overrides.pop(connection, None)

    def override_guests(self, connection: str, overrides: Mapping[str, bool]) -> None:
        """The owner's guest visibility of the connection's entities, by local id; an entity
        not in `overrides` has the plugin's."""
        self._overrides[connection] = dict(overrides)

    def restore(self, record: EntityRecord, value: State, at: float) -> None:
        """A state saved before the hub started, unless the entity is known already."""
        if record.id in self._records:
            return
        self._records[record.id] = record
        self._set(record.id, value, "restored", at)

    def state_changed(self, entity_id: str, state: State | None, status: ReportedStatus) -> None:
        if entity_id in self._held:
            self._set(entity_id, state, status)

    def event_emitted(self, entity_id: str, event: Event) -> None:
        if entity_id in self._held:
            self._watchers.notify(EventEmitted(entity_id, event), self._records[entity_id].types)

    def _set(
        self, entity_id: str, value: State | None, status: EntityStatus, at: float | None = None
    ) -> None:
        old = self._states.get(entity_id)
        if old is not None and old.status == status and old.value == value:
            return
        at = self._clock() if at is None else at
        dumped = None if value is None else value.model_dump(mode="json")
        # The value is a validated model already; checking its dump again costs every change.
        message = StateMessage.model_construct(id=entity_id, value=dumped, status=status, at=at)
        new = EntityState(value, status, at, encoded=message.model_dump_json())
        self._states[entity_id] = new
        self._watchers.notify(StateChanged(entity_id, old, new), self._records[entity_id].types)

    def _forget(self, entity_id: str) -> None:
        self._states.pop(entity_id, None)
        record = self._records.pop(entity_id, None)
        if record is not None:
            self._watchers.notify(EntityRemoved(entity_id), record.types)

    def _of(self, connection: str) -> list[str]:
        return [r.id for r in self._records.values() if r.connection == connection]

    def _info(self, record: EntityRecord) -> EntityInfo:
        overrides = self._overrides.get(record.connection, {})
        guests = overrides.get(record.local_id, record.guests)
        return EntityInfo(record.id, record.connection, record.name, record.types, guests)
