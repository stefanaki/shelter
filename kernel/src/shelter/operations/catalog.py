"""The catalog (§4.4): every operation the hub knows, from the installed plugins' classes, so it
is known while their connections are down; and the checks a call passes before it runs."""

from collections.abc import Iterable, Mapping
from typing import Protocol

from pydantic import JsonValue, ValidationError
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    Call,
    Connection,
    InvalidArguments,
    NotFound,
    OperationSpec,
    Plugin,
    PluginContractError,
    Settings,
    State,
)

from shelter.operations.limits import check_limits
from shelter.registry import Registry
from shelter.validation import issues, summarize

# The schema key that lists the ids of what an operation may target now.
TARGETS_KEY = "x-shelter-targets"


class Connections(Protocol):
    """What operations need of the supervisor (§5.1)."""

    def plugins(self) -> Mapping[str, str]:
        """The plugin id of every connection the hub knows, running or not, by connection
        id."""
        ...

    def running(self, connection: str) -> Connection[Settings] | None:
        """The connection's object while it runs."""
        ...


class OperationCatalog:
    """The installed plugins' operations and the kernel's own. As `hub.catalog` it shows the
    plugins' only: the kernel's are reached through `call` alone."""

    def __init__(
        self, plugins: Iterable[Plugin], registry: Registry, connections: Connections
    ) -> None:
        self._registry = registry
        self._connections = connections
        self._plugins: dict[str, Plugin] = {}
        self._specs: dict[str, OperationSpec] = {}
        self._kernel: dict[str, OperationSpec] = {}
        for plugin in plugins:
            if plugin.id in self._plugins:
                raise PluginContractError(f"two installed plugins have the id {plugin.id!r}")
            self._plugins[plugin.id] = plugin
            for spec in plugin.operations.values():
                # Plugins whose types share an interface share its operations.
                self._specs.setdefault(spec.id, spec)

    def add_kernel(self, namespace: str, specs: Mapping[str, OperationSpec]) -> None:
        if namespace in self._plugins:
            raise RuntimeError(f"{namespace!r} is a plugin's id")
        if any(op.partition(".")[0] == namespace for op in self._kernel):
            raise RuntimeError(f"the kernel's {namespace!r} operations are added already")
        self._kernel |= specs

    def operations(self) -> list[OperationSpec]:
        return sorted(self._specs.values(), key=lambda spec: spec.id)

    def spec(self, op: str) -> OperationSpec:
        try:
            return self._specs[op]
        except KeyError:
            raise NotFound(f"no operation {op!r}") from None

    def find(self, op: str) -> OperationSpec:
        """A plugin's operation or the kernel's."""
        kernel = self._kernel.get(op)
        return kernel if kernel is not None else self.spec(op)

    def is_kernel(self, op: str) -> bool:
        return op in self._kernel

    def schema(
        self, op: str, *, generator: type[GenerateJsonSchema] = GenerateJsonSchema
    ) -> dict[str, JsonValue]:
        """The argument schema, with `TARGETS_KEY`: the ids of the entities, or of the
        connections, it may target now. The values and bounds it offers are theirs."""
        spec = self.spec(op)
        targets = self._targets(spec)
        states: list[State] | None = None
        if spec.target is not None:
            states = []
            for entity_id in targets:
                found = self._registry.state(entity_id)
                if found is not None and found.value is not None:
                    states.append(found.value)
        schema = spec.json_schema(states, generator=generator)
        schema[TARGETS_KEY] = list[JsonValue](targets)
        return schema

    def _targets(self, spec: OperationSpec) -> list[str]:
        """The running entities of its type, or the running connections of its plugin."""
        if spec.target is None:
            plugins = self._connections.plugins()
            return sorted(
                connection
                for connection, plugin in plugins.items()
                if self._serves(plugin, spec.id)
                and self._connections.running(connection) is not None
            )
        return sorted(
            info.id
            for info in self._registry.entities(spec.target.type_id)
            if self._registry.entity(info.id) is not None
        )

    def validate(self, call: Call) -> None:
        """A saved call: its target may be down."""
        self.checked(self.spec(call.op), call.target, call.args)

    def checked(
        self, spec: OperationSpec, target: str, args: Mapping[str, JsonValue]
    ) -> dict[str, object]:
        """The parsed arguments, once `target` is one the operation may target and every
        entity argument names an entity of its type. A running target's state limits the
        arguments. Raises `NotFound` or `InvalidArguments`."""
        kwargs = _parsed(spec, args)
        if self.is_kernel(spec.id):
            self._check_namespace(spec, target)
        elif spec.target is None:
            self._check_connection(spec, target)
        else:
            self._check_entity(spec, spec.target.type_id, target, kwargs)
        for param, entity_class in spec.entities.items():
            entity_id = str(kwargs[param])
            record = self._registry.record(entity_id)
            if record is None or entity_class.type_id not in record.types:
                raise InvalidArguments(
                    f"{spec.id}: {param}={entity_id} is not a {entity_class.type_id}"
                )
        return kwargs

    def _check_namespace(self, spec: OperationSpec, target: str) -> None:
        namespace = spec.id.partition(".")[0]
        if target != namespace:
            raise NotFound(f"{spec.id} runs on {namespace!r}, not {target!r}")

    def _check_connection(self, spec: OperationSpec, target: str) -> None:
        plugin = self._connections.plugins().get(target)
        if plugin is None:
            raise NotFound(f"no connection {target!r}")
        if not self._serves(plugin, spec.id):
            raise InvalidArguments(f"{spec.id} cannot target {target}, a {plugin} connection")

    def _check_entity(
        self, spec: OperationSpec, type_id: str, target: str, kwargs: Mapping[str, object]
    ) -> None:
        record = self._registry.record(target)
        if record is None:
            raise NotFound(f"no entity {target!r}")
        if type_id not in record.types:
            raise InvalidArguments(f"{spec.id} cannot target {target}, a {record.types[0]}")
        if self._registry.entity(target) is not None:
            state = self._registry.state(target)
            check_limits(spec, target, None if state is None else state.value, kwargs)

    def _serves(self, plugin: str, op: str) -> bool:
        installed = self._plugins.get(plugin)
        return installed is not None and op in installed.operations


def _parsed(spec: OperationSpec, args: Mapping[str, JsonValue]) -> dict[str, object]:
    try:
        parsed = spec.args.model_validate(args)
    except ValidationError as err:
        raise InvalidArguments(f"{spec.id}: {summarize(err, 'arguments')}", issues(err)) from None
    return {name: getattr(parsed, name) for name in spec.params}
