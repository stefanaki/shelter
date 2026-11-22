"""The operation registry: every plugin's operations, and the one way to check and run a call."""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from pydantic import JsonValue, ValidationError
from shelter_core import (
    ConfirmationRequired,
    Connection,
    ConnectionUnavailable,
    Entity,
    EntityType,
    InvalidArguments,
    NotFound,
    OperationFailed,
    OperationSpec,
    OperationTimeout,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Ref,
    Settings,
    ShelterError,
    describe_error,
)
from shelter_core.operations import CONNECTION_ARG, operation_meta, read_operation

from shelter.caller import Caller
from shelter.validation import issues, summarize

log = logging.getLogger(__name__)

# Namespaces of the kernel's own operations; no plugin may take one as its id.
KERNEL_NAMESPACES = frozenset({"connections", "clients", "pairing", "agent"})


class RunningConnection(Protocol):
    """What the registry needs of a running connection; its scope provides it."""

    @property
    def id(self) -> str: ...
    @property
    def plugin(self) -> Plugin: ...
    @property
    def instance(self) -> Connection[Settings]: ...

    def entity(self, local_id: str) -> Entity | None: ...


@dataclass(frozen=True, slots=True)
class Call:
    """A checked call: arguments parsed, the target entity resolved and passed as a `Ref`."""

    spec: OperationSpec
    entity: Entity | None
    # The entity's connection, else the `connection` argument; `None` lets `run` pick the
    # only running one, so a call checks while its connection is down.
    connection: str | None
    kwargs: Mapping[str, object]
    # The entities its later `Ref` parameters name.
    refs: tuple[Entity, ...] = ()


class Operations:
    """Operation metadata comes from the plugin classes, so it is known while a plugin is
    down. Calls go to the running connections that scopes attach."""

    def __init__(self) -> None:
        self._plugins: dict[str, Plugin] = {}
        self._specs: dict[str, OperationSpec] = {}
        self._running: dict[str, RunningConnection] = {}
        # Every connection the hub knows, running or not, with its plugin's id.
        self._known: dict[str, str] = {}
        self._kernel: dict[str, Callable[..., Awaitable[object]]] = {}

    def add_kernel(self, namespace: str, handlers: object) -> None:
        """Register the `@action` and `@query` methods of `handlers` as
        `<namespace>.<method>`: kernel operations, owner-only and hidden from the agent."""
        if namespace not in KERNEL_NAMESPACES:
            raise RuntimeError(f"{namespace!r} is not a kernel namespace")
        for name, fn in vars(type(handlers)).items():
            meta = operation_meta(fn)
            if meta is None:
                continue
            spec = read_operation(f"{namespace}.{name}", fn, meta)
            if meta.guests or meta.agent:
                raise RuntimeError(f"{spec.id}: kernel operations are owner-only, no tools")
            if spec.id in self._specs:
                raise RuntimeError(f"{spec.id} is already added")
            self._specs[spec.id] = spec
            self._kernel[spec.id] = getattr(handlers, name)

    def add_plugin(self, plugin: Plugin) -> None:
        known = self._plugins.get(plugin.id)
        if known is plugin:
            return
        if known is not None:
            raise PluginContractError(f"plugin {plugin.id!r} is already added")
        if plugin.id in KERNEL_NAMESPACES:
            raise PluginContractError(f"plugin id {plugin.id!r} is a kernel namespace")
        self._plugins[plugin.id] = plugin
        for spec in plugin.operations.values():
            # Plugins that implement one contract share its specs.
            self._specs.setdefault(spec.id, spec)

    def add_connection(self, connection: str, plugin: str) -> None:
        """A connection of `plugin` exists: its entities are unavailable while it is down,
        not unknown."""
        self._known[connection] = plugin

    def remove_connection(self, connection: str) -> None:
        self._known.pop(connection, None)

    def attach(self, running: RunningConnection) -> None:
        if running.id in self._running:
            raise RuntimeError(f"connection {running.id!r} is already attached")
        self.add_plugin(running.plugin)
        self.add_connection(running.id, running.plugin.id)
        self._running[running.id] = running

    def detach(self, connection: str) -> None:
        self._running.pop(connection, None)

    def spec(self, op: str) -> OperationSpec:
        try:
            return self._specs[op]
        except KeyError:
            raise NotFound(f"no operation {op!r}") from None

    def plugin_specs(self) -> list[OperationSpec]:
        """Every plugin operation's spec, by id."""
        return sorted(
            (spec for op, spec in self._specs.items() if op not in self._kernel),
            key=lambda spec: spec.id,
        )

    def running_plugins(self) -> list[Plugin]:
        """The plugins with a running connection, by id."""
        plugins = {r.plugin.id: r.plugin for r in self._running.values()}
        return [plugins[id] for id in sorted(plugins)]

    def serving(self, op: str) -> list[str]:
        """The running connections that serve `op`, by id."""
        return sorted(r.id for r in self._running.values() if op in r.plugin.operations)

    def validate(self, op: str, args: Mapping[str, JsonValue]) -> Call:
        """Parse `args`, resolve the target entity, check its type, options and ranges."""
        spec = self.spec(op)
        values = dict(args)
        connection: str | None = None
        if spec.entity_param is None and op not in self._kernel and CONNECTION_ARG in values:
            given = values.pop(CONNECTION_ARG)
            if not isinstance(given, str):
                raise InvalidArguments(f"{op}: {CONNECTION_ARG} must be a connection id")
            connection = given
        try:
            parsed = spec.args.model_validate(values)
        except ValidationError as err:
            raise InvalidArguments(f"{op}: {summarize(err, 'arguments')}", issues(err)) from None
        kwargs: dict[str, object] = {name: getattr(parsed, name) for name in spec.params}
        entity: Entity | None = None
        if spec.entity_param is not None:
            entity = self._entity(spec, str(kwargs[spec.entity_param]))
            kwargs[spec.entity_param] = Ref(entity)
            for param, key in spec.options.items():
                value = kwargs[param]
                if value is not None and value not in entity.options.get(key, ()):
                    raise InvalidArguments(f"{op}: {param}={value!r} is not offered by {entity.id}")
            for param, key in spec.ranges.items():
                value, bounds = kwargs[param], entity.ranges.get(key)
                if bounds is None or not isinstance(value, int):
                    continue
                low, high = bounds
                if not low <= value <= high:
                    raise InvalidArguments(
                        f"{op}: {param}={value} is outside {low} to {high} for {entity.id}"
                    )
            connection = entity.connection
        refs: list[Entity] = []
        for param, type_ in spec.refs.items():
            named = self._named(spec, str(kwargs[param]), type_)
            kwargs[param] = Ref(named)
            refs.append(named)
        return Call(spec, entity, connection, kwargs, tuple(refs))

    def check(self, op: str, args: Mapping[str, JsonValue]) -> None:
        """`validate` for a call that runs later (a saved step): an entity whose connection
        exists but is down passes once the arguments parse."""
        try:
            call = self.validate(op, args)
        except ConnectionUnavailable:
            return
        if call.entity is not None or call.connection is None:
            return
        plugin = self._plugins.get(self._known.get(call.connection, ""))
        if plugin is None or op not in plugin.operations:
            raise InvalidArguments(f"{op}: no connection {call.connection!r} serves it")

    async def run(
        self, op: str, args: Mapping[str, JsonValue], caller: Caller, *, confirmed: bool = False
    ) -> object:
        """The one way to run an operation: the UI, the agent and automations all use it."""
        spec = self.spec(op)
        if caller.role == "guest" and not spec.meta.guests:
            raise PermissionDenied(f"{op} is not allowed for guests")
        call = self.validate(op, args)
        if caller.role == "guest":
            for entity in (call.entity, *call.refs):
                if entity is not None and not entity.guests:
                    raise PermissionDenied(f"{entity.id} is not visible to guests")
        if spec.meta.confirm and not confirmed:
            raise ConfirmationRequired(f"{op} needs a person's approval")
        method = self._kernel.get(op) or self._method(call)
        return await bounded(f"{op} for {caller.name}", spec.meta.timeout, method(**call.kwargs))

    def running(self, connection: str) -> RunningConnection:
        """A running connection, for the hub's own calls into it."""
        running = self._running.get(connection)
        if running is not None:
            return running
        if connection in self._known:
            raise ConnectionUnavailable(f"connection {connection!r} is not running")
        raise NotFound(f"no connection {connection!r}")

    def target(self, entity_id: str) -> tuple[Entity, Connection[Settings]]:
        """An entity and its running connection, for the hub's own calls into a plugin
        (a contract's hub-only methods)."""
        connection, _, local_id = entity_id.partition(".")
        running = self._running.get(connection)
        entity = running.entity(local_id) if running is not None else None
        if entity is not None and running is not None:
            return entity, running.instance
        if running is None and connection in self._known:
            raise ConnectionUnavailable(f"connection {connection!r} is not running")
        raise NotFound(f"no entity {entity_id!r}")

    def _entity(self, spec: OperationSpec, entity_id: str) -> Entity:
        connection, _, local_id = entity_id.partition(".")
        running = self._running.get(connection)
        if running is None and connection not in self._known:
            raise InvalidArguments(f"{spec.id}: no entity {entity_id!r}")
        if running is None:
            raise ConnectionUnavailable(f"{spec.id}: connection {connection!r} is not running")
        entity = running.entity(local_id)
        if entity is None:
            raise InvalidArguments(f"{spec.id}: no entity {entity_id!r}")
        assert spec.entity_type is not None
        if spec.id not in running.plugin.operations or not issubclass(
            entity.type, spec.entity_type
        ):
            raise InvalidArguments(f"{spec.id} cannot target {entity_id} ({entity.type_id})")
        return entity

    def _named(self, spec: OperationSpec, entity_id: str, type_: type[EntityType]) -> Entity:
        """The entity a later `Ref` names: of any connection, of its type."""
        connection, _, local_id = entity_id.partition(".")
        running = self._running.get(connection)
        if running is None and connection in self._known:
            raise ConnectionUnavailable(f"{spec.id}: connection {connection!r} is not running")
        entity = running.entity(local_id) if running is not None else None
        if entity is None or not issubclass(entity.type, type_):
            raise InvalidArguments(f"{spec.id}: {entity_id} is not a {type_.type_name()}")
        return entity

    def _method(self, call: Call) -> Callable[..., Awaitable[object]]:
        return getattr(self._route(call).instance, call.spec.method)

    def _route(self, call: Call) -> RunningConnection:
        op = call.spec.id
        connection = call.connection if call.connection is not None else self._only(op)
        running = self._running.get(connection)
        if running is None or op not in running.plugin.operations:
            raise ConnectionUnavailable(f"{op}: no running connection {connection!r}")
        return running

    def _only(self, op: str) -> str:
        """The one running connection that serves `op`."""
        serving = self.serving(op)
        if not serving:
            raise ConnectionUnavailable(f"{op}: no connection is running")
        if len(serving) > 1:
            raise InvalidArguments(f"{op}: give {CONNECTION_ARG}, one of {', '.join(serving)}")
        return serving[0]


async def bounded[T](what: str, seconds: float, call: Awaitable[T]) -> T:
    """Await a plugin's code under a deadline. An error that is not a `ShelterError` becomes
    `OperationFailed`; the deadline passing is `OperationTimeout`."""
    deadline = asyncio.timeout(seconds)
    try:
        async with deadline:
            return await call
    except ShelterError:
        raise
    except Exception as err:
        if isinstance(err, TimeoutError) and deadline.expired():
            raise OperationTimeout(f"{what} timed out after {seconds} s") from None
        log.exception("%s failed", what)
        raise OperationFailed(f"{what} failed: {describe_error(err)}") from err
