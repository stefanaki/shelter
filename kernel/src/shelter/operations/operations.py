"""The one way to run an operation (§5.3): the UI, the agent and automations all use it."""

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
from shelter.operations.catalog import Connections, OperationCatalog
from shelter.operations.proxies import Proxies
from shelter.registry import Registry


class Operations:
    """Calls go to the entity objects in the registry and the connection objects of the
    supervisor; the kernel's own operations go to the handlers it adds."""

    def __init__(
        self,
        plugins: Iterable[Plugin],
        registry: Registry,
        connections: Connections,
        proxies: Proxies,
    ) -> None:
        self._registry = registry
        self._connections = connections
        self._proxies = proxies
        self._catalog = OperationCatalog(plugins, registry, connections)
        self._kernel: dict[str, object] = {}

    @property
    def catalog(self) -> OperationCatalog:
        return self._catalog

    def add_kernel(self, namespace: str, handlers: object) -> None:
        """Add the `@action` and `@query` methods of `handlers` as `<namespace>.<method>`,
        called with the target `namespace`. They are owner-only and no agent tools."""
        specs = connection_operations(type(handlers), namespace)
        for spec in specs.values():
            if spec.meta.guests or spec.meta.agent:
                raise RuntimeError(f"{spec.id}: kernel operations are owner-only, no tools")
        self._catalog.add_kernel(namespace, specs)
        self._kernel[namespace] = handlers

    async def call(
        self,
        target: str,
        op: str,
        args: Mapping[str, JsonValue],
        caller: Caller,
        *,
        confirmed: bool = False,
    ) -> object:
        """Run `op` on `target`, an entity id or a connection id, as `caller`."""
        spec = self._catalog.find(op)
        if caller.role == "guest" and not spec.meta.guests:
            raise PermissionDenied(f"{op} is not allowed for guests")
        kwargs = self._catalog.checked(spec, target, args)
        method = self._method(spec, target)
        named: list[str] = []
        for param, entity_class in spec.entities.items():
            entity_id = str(kwargs[param])
            # Refused now, not at the proxy's first use, so the call has no half effect.
            self._running_entity(op, entity_id)
            kwargs[param] = self._proxies.get(entity_class, entity_id)
            named.append(entity_id)
        if caller.role == "guest":
            self._check_guests(op, [target, *named] if spec.target is not None else named)
        if spec.meta.confirm and not confirmed:
            raise ConfirmationRequired(f"{op} needs a person's approval")
        what = f"{op} on {target} for {caller.name}"
        return await bounded(what, spec.meta.timeout, method(**kwargs))

    def _method(self, spec: OperationSpec, target: str) -> Callable[..., Awaitable[object]]:
        if self._catalog.is_kernel(spec.id):
            return getattr(self._kernel[target], spec.method)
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

    def _check_guests(self, op: str, entity_ids: list[str]) -> None:
        for entity_id in entity_ids:
            info = self._registry.info(entity_id)
            if info is None or not info.guests:
                raise PermissionDenied(f"{op}: {entity_id} is not visible to guests")
