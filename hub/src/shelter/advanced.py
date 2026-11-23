"""The advanced tier for one connection (§4.7): its `hub` and `clients` members. What it
registers there is undone when its scope closes."""

from collections.abc import Callable, Mapping
from typing import Protocol

from pydantic import JsonValue
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    ChannelHandler,
    ConnectionUnavailable,
    Entity,
    EntityType,
    OperationSpec,
    PluginContractError,
    Role,
    StateListener,
)
from shelter_core.media import PlayState, Stream, StreamRequest

from shelter import media
from shelter.caller import Caller
from shelter.channels import Channels
from shelter.operations import Operations
from shelter.state import EntityState, State


class Topology(Protocol):
    """Which connections run which entities; the supervisor."""

    def connections(self) -> list[str]: ...
    def entities(self, connection: str) -> list[Entity]: ...
    def on_change(self, listener: Callable[[str], None]) -> Callable[[], None]: ...


class _Removers:
    """Removers of what a connection registered; all run when it closes."""

    def __init__(self, connection: str) -> None:
        self._connection = connection
        self._removers: dict[int, Callable[[], None]] = {}
        self._next = 0
        self._closed = False

    def keep(self, remove: Callable[[], None]) -> Callable[[], None]:
        if self._closed:
            remove()
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")
        key = self._next
        self._next += 1
        self._removers[key] = remove

        def removed() -> None:
            if self._removers.pop(key, None) is not None:
                remove()

        return removed

    def close(self) -> None:
        self._closed = True
        removers, self._removers = self._removers, {}
        for remove in removers.values():
            remove()


class OperationCatalog:
    """`self.hub.catalog`: the operation registry's metadata and checks, without running."""

    def __init__(self, operations: Operations, topology: Topology) -> None:
        self._operations = operations
        self._topology = topology

    def spec(self, op: str) -> OperationSpec:
        return self._operations.spec(op)

    def validate(self, op: str, args: Mapping[str, JsonValue]) -> None:
        self._operations.check(op, args)

    def operations(self) -> list[OperationSpec]:
        return self._operations.plugin_specs()

    def schema(
        self, op: str, *, generator: type[GenerateJsonSchema] = GenerateJsonSchema
    ) -> dict[str, JsonValue]:
        spec = self._operations.spec(op)
        serving = self._operations.serving(op)
        entities: list[Entity] = []
        if spec.entity_type is not None:
            entities = sorted(
                (
                    e
                    for c in serving
                    for e in self._topology.entities(c)
                    if issubclass(e.type, spec.entity_type)
                ),
                key=lambda e: e.id,
            )
        return spec.json_schema(entities, connections=serving, generator=generator)


class HubAccess:
    """A connection's `self.hub`. Its calls run as an owner named after the connection,
    confirmed: the plugin ships with the hub or was installed by an owner (D2)."""

    def __init__(
        self, connection: str, *, state: State, operations: Operations, topology: Topology
    ) -> None:
        self._state = state
        self._operations = operations
        self._topology = topology
        self._caller = Caller("owner", connection)
        self._removers = _Removers(connection)
        self._catalog = OperationCatalog(operations, topology)

    @property
    def catalog(self) -> OperationCatalog:
        return self._catalog

    def state(self, entity_id: str) -> EntityState | None:
        return self._state.get(entity_id)

    def entities(self, type: type[EntityType] = EntityType) -> list[Entity]:
        topology = self._topology
        return [
            e
            for c in topology.connections()
            for e in topology.entities(c)
            if issubclass(e.type, type)
        ]

    def on_change(
        self,
        listener: StateListener,
        *,
        type: type[EntityType] | None = None,
        entity: str | None = None,
    ) -> Callable[[], None]:
        def filtered(entity_id: str, old: EntityState | None, new: EntityState) -> None:
            if entity is not None and entity_id != entity:
                return
            if type is not None and not (
                isinstance(new.value, type) or (old is not None and isinstance(old.value, type))
            ):
                return
            listener(entity_id, old, new)

        return self._removers.keep(self._state.on_change(filtered))

    def on_entities(self, listener: Callable[[str], None]) -> Callable[[], None]:
        return self._removers.keep(self._topology.on_change(listener))

    async def run(self, op: str, args: Mapping[str, JsonValue]) -> object:
        return await self._operations.run(op, args, self._caller, confirmed=True)

    async def stream(self, request: StreamRequest) -> Stream:
        return await media.stream(self._operations, request)

    async def progress(
        self, item: str, position: float, state: PlayState, session: str | None
    ) -> None:
        await media.progress(self._operations, item, position, state, session)

    def close(self) -> None:
        self._removers.close()


class ScopeClients:
    """A connection's `self.clients`: the channels it registered, unregistered on close."""

    def __init__(self, connection: str, channels: Channels) -> None:
        self._connection = connection
        self._channels = channels
        self._own: set[str] = set()
        self._removers = _Removers(connection)

    def register(self, channel: str, handler: ChannelHandler) -> None:
        self._channels.register(channel, handler)
        self._removers.keep(lambda: self._channels.unregister(channel))
        self._own.add(channel)

    def broadcast(
        self, channel: str, msg: Mapping[str, JsonValue], *, role: Role | None = None
    ) -> None:
        if channel not in self._own:
            raise PluginContractError(f"{self._connection}: channel {channel!r} is not its own")
        self._channels.broadcast(channel, msg, role=role)

    def close(self) -> None:
        self._own.clear()
        self._removers.close()
