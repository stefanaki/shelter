from collections.abc import Callable, Mapping

from pydantic import JsonValue
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    Call,
    Caller,
    Clients,
    ConnectionUnavailable,
    Entity,
    EntityInfo,
    EntityState,
    EntityTypeInfo,
    FormSpec,
    OperationSpec,
    PairedClient,
    PluginContractError,
    PluginInfo,
    Role,
    State,
    Watcher,
)

from shelter.operations import OperationCatalog, Operations, Proxies
from shelter.registry import Registry


class Removers:
    """Removers of what a connection registered; all run when it stops."""

    def __init__(self, connection: str) -> None:
        self._connection = connection
        self._removers: dict[int, Callable[[], None]] = {}
        self._next = 0
        self._closed = False

    def keep(self, remove: Callable[[], None]) -> Callable[[], None]:
        """Returns a remover that runs `remove` once, now or when the connection stops."""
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


class DoorClients:
    """`self.hub.clients`."""

    def __init__(self, clients: Clients, removers: Removers) -> None:
        self._clients = clients
        self._removers = removers

    def paired(self) -> list[PairedClient]:
        return self._clients.paired()

    def watch_revoked(self, watcher: Callable[[str], None]) -> Callable[[], None]:
        return self._removers.keep(self._clients.watch_revoked(watcher))


class DoorCatalog:
    """`self.hub.catalog`: the operations' catalog, without the hub's own members."""

    def __init__(self, catalog: OperationCatalog) -> None:
        self._catalog = catalog

    def plugins(self) -> list[PluginInfo]:
        return self._catalog.plugins()

    def types(self) -> list[EntityTypeInfo]:
        return self._catalog.types()

    def operations(self) -> list[OperationSpec]:
        return self._catalog.operations()

    def spec(self, op: str) -> OperationSpec:
        return self._catalog.spec(op)

    def schema(
        self,
        op: str,
        *,
        caller: Caller | None = None,
        generator: type[GenerateJsonSchema] = GenerateJsonSchema,
    ) -> dict[str, JsonValue]:
        return self._catalog.schema(op, caller=caller, generator=generator)

    def form(self, op: str, *, caller: Caller | None = None) -> FormSpec:
        return self._catalog.form(op, caller=caller)

    def validate(self, call: Call) -> None:
        self._catalog.validate(call)


class HubDoor:
    """A connection's `self.hub`. Its calls run as an owner named after the connection,
    unless they name another caller."""

    def __init__(
        self,
        connection: str,
        *,
        registry: Registry,
        proxies: Proxies,
        operations: Operations,
        clients: Clients,
        public_url: str | None,
    ) -> None:
        self._connection = connection
        self._registry = registry
        self._proxies = proxies
        self._operations = operations
        self._public_url = public_url
        self._removers = Removers(connection)
        self._clients = DoorClients(clients, self._removers)
        self._catalog = DoorCatalog(operations.catalog)

    @property
    def public_url(self) -> str | None:
        return self._public_url

    @property
    def catalog(self) -> DoorCatalog:
        return self._catalog

    @property
    def clients(self) -> DoorClients:
        return self._clients

    def state(self, entity_id: str) -> EntityState | None:
        return self._registry.state(entity_id)

    def entities(self, type: type[Entity[State]] | None = None) -> list[EntityInfo]:
        return self._registry.entities(None if type is None else _type_id(type))

    def sees(self, role: Role, entity_id: str) -> bool:
        info = self._registry.info(entity_id)
        return info is not None and info.visible_to(role)

    def get[E: Entity[State]](
        self, type: type[E], entity_id: str, *, timeout: float | None = None
    ) -> E:
        return self._proxies.get(type, entity_id, timeout=timeout)

    def all[E: Entity[State]](self, type: type[E]) -> list[E]:
        return self._proxies.all(type)

    def watch(
        self,
        watcher: Watcher,
        *,
        type: type[Entity[State]] | None = None,
        entity: str | None = None,
    ) -> Callable[[], None]:
        type_id = None if type is None else _type_id(type)
        return self._removers.keep(self._registry.watch(watcher, type=type_id, entity=entity))

    async def call(
        self,
        target: str,
        op: str,
        args: Mapping[str, JsonValue] | None = None,
        *,
        caller: Caller | None = None,
        confirmed: bool = False,
    ) -> object:
        return await self._operations.call(
            target,
            op,
            args or {},
            caller or Caller("owner", self._connection),
            confirmed=confirmed,
        )

    def close(self) -> None:
        self._removers.close()


def _type_id(cls: type[Entity[State]]) -> str:
    if cls.helper:
        raise PluginContractError(f"{cls.__name__} is a helper, not an entity type")
    return cls.type_id
