from collections.abc import Awaitable, Callable, Iterable, Mapping

from pydantic import JsonValue
from shelter_core import (
    Caller,
    ConfirmationRequired,
    ConnectionUnavailable,
    Entity,
    OperationSpec,
    PermissionDenied,
    Plugin,
    State,
    connection_operations,
)

from shelter.operations.bounded import bounded
from shelter.operations.catalog import HUB_NAMESPACES, Connections, OperationCatalog
from shelter.operations.in_flight import InFlight
from shelter.operations.proxies import Proxies
from shelter.registry import Registry


class Operations:
    """Calls go to the entity objects in the registry and the connection objects of the
    supervisor; the hub's own operations go to the handlers it adds."""

    def __init__(
        self,
        plugins: Iterable[Plugin],
        registry: Registry,
        connections: Connections,
        proxies: Proxies,
        in_flight: InFlight,
    ) -> None:
        self._registry = registry
        self._connections = connections
        self._proxies = proxies
        self._in_flight = in_flight
        self._catalog = OperationCatalog(plugins, registry, connections)
        self._hub: dict[str, object] = {}

    @property
    def catalog(self) -> OperationCatalog:
        return self._catalog

    def add_hub(self, namespace: str, handlers: object) -> None:
        """Add the `@action` and `@query` methods of `handlers` as `<namespace>.<method>`,
        called with the target `namespace`. They are owner-only and no agent tools."""
        if namespace not in HUB_NAMESPACES:
            raise RuntimeError(f"{namespace!r} is not a hub namespace")
        if namespace in self._hub:
            raise RuntimeError(f"the hub's {namespace!r} operations are added already")
        specs = connection_operations(type(handlers), namespace)
        for spec in specs.values():
            if spec.meta.guests or spec.meta.agent:
                raise RuntimeError(f"{spec.id}: hub operations are owner-only, no tools")
        self._catalog.add_hub(specs)
        self._hub[namespace] = handlers

    async def call(
        self,
        target: str,
        op: str,
        args: Mapping[str, JsonValue],
        caller: Caller,
        *,
        confirmed: bool = False,
    ) -> object:
        """Run `op` on `target` as `caller`. The target is an entity id, a connection id, or
        for a hub operation its namespace."""
        spec = self._catalog.find(op)
        if caller.role == "guest" and not spec.meta.guests:
            raise PermissionDenied(f"{op} is not allowed for guests")
        kwargs = self._catalog.checked(spec, target, args, caller.role)
        method = self._method(spec, target)
        for param, entity_class in spec.entities.items():
            entity_id = str(kwargs[param])
            # Refused now, not at the proxy's first use, so the call has no half effect.
            self._running_entity(op, entity_id)
            kwargs[param] = self._proxies.get(entity_class, entity_id)
        if spec.caller is not None:
            kwargs[spec.caller] = caller
        if spec.meta.confirm and not confirmed:
            raise ConfirmationRequired(f"{op} needs a person's approval")
        what = f"{op} on {target} for {caller.name}"
        if self._catalog.is_hub(spec.id):
            return await bounded(what, spec.meta.timeout, method(**kwargs))
        # An entity's operation runs in its connection: `<connection>.<local id>`.
        connection = target if spec.target is None else target.rpartition(".")[0]
        call = self._in_flight.run(connection, method(**kwargs))
        return await bounded(what, spec.meta.timeout, call)

    def _method(self, spec: OperationSpec, target: str) -> Callable[..., Awaitable[object]]:
        if self._catalog.is_hub(spec.id):
            return getattr(self._hub[target], spec.method)
        if spec.target is not None:
            return getattr(self._running_entity(spec.id, target), spec.method)
        connection = self._connections.running(target)
        if connection is None:
            raise ConnectionUnavailable(f"{spec.id}: connection {target!r} is not running")
        return getattr(connection, spec.method)

    def _running_entity(self, op: str, entity_id: str) -> Entity[State]:
        entity = self._registry.entity(entity_id)
        if entity is None:
            connection = entity_id.rpartition(".")[0]
            raise ConnectionUnavailable(f"{op}: connection {connection!r} is not running")
        return entity
