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
from shelter_core.operations import CONNECTION_ARG

from shelter.caller import Caller
from shelter.validation import summarize

log = logging.getLogger(__name__)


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


class Operations:
    """Operation metadata comes from the plugin classes, so it is known while a plugin is
    down. Calls go to the running connections that scopes attach."""

    def __init__(self) -> None:
        self._plugins: dict[str, Plugin] = {}
        self._specs: dict[str, OperationSpec] = {}
        self._running: dict[str, RunningConnection] = {}
        # Every connection the hub knows, running or not.
        self._known: set[str] = set()

    def add_plugin(self, plugin: Plugin) -> None:
        known = self._plugins.get(plugin.id)
        if known is plugin:
            return
        if known is not None:
            raise PluginContractError(f"plugin {plugin.id!r} is already added")
        self._plugins[plugin.id] = plugin
        for spec in plugin.operations.values():
            # Plugins that implement one contract share its specs.
            self._specs.setdefault(spec.id, spec)

    def add_connection(self, connection: str) -> None:
        """A connection exists: its entities are unavailable while it is down, not unknown."""
        self._known.add(connection)

    def remove_connection(self, connection: str) -> None:
        self._known.discard(connection)

    def attach(self, running: RunningConnection) -> None:
        if running.id in self._running:
            raise RuntimeError(f"connection {running.id!r} is already attached")
        self.add_plugin(running.plugin)
        self.add_connection(running.id)
        self._running[running.id] = running

    def detach(self, connection: str) -> None:
        self._running.pop(connection, None)

    def spec(self, op: str) -> OperationSpec:
        try:
            return self._specs[op]
        except KeyError:
            raise NotFound(f"no operation {op!r}") from None

    def validate(self, op: str, args: Mapping[str, JsonValue]) -> Call:
        """Parse `args`, resolve the target entity, check its type and options."""
        spec = self.spec(op)
        values = dict(args)
        connection: str | None = None
        if spec.entity_param is None and CONNECTION_ARG in values:
            given = values.pop(CONNECTION_ARG)
            if not isinstance(given, str):
                raise InvalidArguments(f"{op}: {CONNECTION_ARG} must be a connection id")
            connection = given
        try:
            parsed = spec.args.model_validate(values)
        except ValidationError as err:
            raise InvalidArguments(f"{op}: {summarize(err, 'arguments')}") from None
        kwargs: dict[str, object] = {name: getattr(parsed, name) for name in spec.params}
        entity: Entity | None = None
        if spec.entity_param is not None:
            entity = self._entity(spec, str(kwargs[spec.entity_param]))
            kwargs[spec.entity_param] = Ref(entity)
            for param, key in spec.options.items():
                value = kwargs[param]
                if value is not None and value not in entity.options.get(key, ()):
                    raise InvalidArguments(f"{op}: {param}={value!r} is not offered by {entity.id}")
            connection = entity.connection
        return Call(spec, entity, connection, kwargs)

    async def run(
        self, op: str, args: Mapping[str, JsonValue], caller: Caller, *, confirmed: bool = False
    ) -> object:
        """The one way to run an operation: the UI, the agent and automations all use it."""
        spec = self.spec(op)
        if caller.role == "guest" and not spec.meta.guests:
            raise PermissionDenied(f"{op} is not allowed for guests")
        call = self.validate(op, args)
        if caller.role == "guest" and call.entity is not None and not call.entity.guests:
            raise PermissionDenied(f"{call.entity.id} is not visible to guests")
        if spec.meta.confirm and not confirmed:
            raise ConfirmationRequired(f"{op} needs a person's approval")
        method: Callable[..., Awaitable[object]] = getattr(self._route(call).instance, spec.method)
        deadline = asyncio.timeout(spec.meta.timeout)
        try:
            async with deadline:
                return await method(**call.kwargs)
        except ShelterError:
            raise
        except Exception as err:
            if isinstance(err, TimeoutError) and deadline.expired():
                raise OperationTimeout(f"{op} timed out after {spec.meta.timeout} s") from None
            log.exception("%s failed for %s", op, caller.name)
            raise OperationFailed(f"{op} failed: {describe_error(err)}") from err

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

    def _route(self, call: Call) -> RunningConnection:
        op = call.spec.id
        connection = call.connection if call.connection is not None else self._only(op)
        running = self._running.get(connection)
        if running is None or op not in running.plugin.operations:
            raise ConnectionUnavailable(f"{op}: no running connection {connection!r}")
        return running

    def _only(self, op: str) -> str:
        """The one running connection that serves `op`."""
        serving = sorted(r.id for r in self._running.values() if op in r.plugin.operations)
        if not serving:
            raise ConnectionUnavailable(f"{op}: no connection is running")
        if len(serving) > 1:
            raise InvalidArguments(f"{op}: give {CONNECTION_ARG}, one of {', '.join(serving)}")
        return serving[0]
