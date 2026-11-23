"""A running connection's entities: what it registered, with the owner's guest overrides."""

import dataclasses
from collections.abc import Callable, Iterable, Mapping

from shelter_core import Entity, EntityType, Plugin, PluginContractError

from shelter.state import State


class ConnectionEntities:
    """A connection's entities. `guests` holds the owner's visibility overrides (D10)."""

    def __init__(
        self, connection: str, plugin: Plugin, state: State, guests: Mapping[str, bool]
    ) -> None:
        self._connection = connection
        self._plugin = plugin
        self._state = state
        self._guests = dict(guests)
        # The plugin's own visibility for each entity, before the owner's override.
        self._defaults: dict[str, bool] = {}
        self._owned: dict[str, Entity] = {}
        self.changed: Callable[[], None] = _nothing

    def add[T: EntityType](
        self,
        local_id: str,
        type: type[T],
        name: str,
        *,
        capabilities: Iterable[str] = (),
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
        ranges: Mapping[str, tuple[int, int]] | None = None,
    ) -> "_Handle[T]":
        if not type.contract and type not in self._plugin.types:
            raise PluginContractError(
                f"{self._connection}: entity type {type.type_name()} is not in the plugin's types"
            )
        self._owned[local_id] = Entity.create(
            self._connection,
            self._plugin.id,
            local_id,
            type,
            name,
            capabilities,
            options,
            self._guests.get(local_id, guests),
            ranges,
        )
        self._defaults[local_id] = guests
        self.changed()
        return _Handle[T](self, local_id)

    def __getitem__(self, local_id: str) -> "_Handle[EntityType]":
        self.require(local_id)
        return _Handle[EntityType](self, local_id)

    def override(self, local_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity; None restores the plugin's."""
        if guests is None:
            self._guests.pop(local_id, None)
        else:
            self._guests[local_id] = guests
        entity = self._owned.get(local_id)
        if entity is not None:
            visible = self._defaults[local_id] if guests is None else guests
            self._owned[local_id] = dataclasses.replace(entity, guests=visible)

    def remove(self, local_id: str) -> None:
        self._defaults.pop(local_id, None)
        entity = self._owned.pop(local_id, None)
        if entity is not None:
            self._state.forget(entity.id)
            self.changed()

    def get(self, local_id: str) -> Entity | None:
        return self._owned.get(local_id)

    def all(self) -> list[Entity]:
        return list(self._owned.values())

    def require(self, local_id: str) -> Entity:
        entity = self._owned.get(local_id)
        if entity is None:
            raise PluginContractError(f"{self._connection}: no entity {local_id!r}")
        return entity

    @property
    def state(self) -> State:
        return self._state

    def offline(self) -> None:
        for entity in self._owned.values():
            self._state.offline(entity.id)


def _nothing() -> None:
    pass


class _Handle[T: EntityType]:
    """Looks its entity up on every use, so a handle to a removed entity fails."""

    def __init__(self, entities: ConnectionEntities, local_id: str) -> None:
        self._entities = entities
        self._local_id = local_id

    @property
    def entity(self) -> Entity:
        return self._entities.require(self._local_id)

    def set(self, value: T) -> None:
        entity = self.entity
        if not isinstance(value, entity.type):
            raise PluginContractError(
                f"{entity.id}: a {type(value).type_name()} value for a {entity.type.type_name()}"
            )
        self._entities.state.set(entity.id, value)

    def update(self, **changes: object) -> None:
        self._entities.state.update(self.entity.id, changes)

    def offline(self) -> None:
        self._entities.state.offline(self.entity.id)
