from collections.abc import Iterable, Mapping
from typing import Protocol

from pydantic import JsonValue, ValidationError
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    TARGETS_KEY,
    Call,
    Caller,
    Connection,
    Entity,
    EntityTypeInfo,
    EventInfo,
    FormSpec,
    InvalidArguments,
    NotFound,
    OperationSpec,
    PermissionDenied,
    Plugin,
    PluginContractError,
    PluginInfo,
    Role,
    Settings,
    State,
    summarize,
)

from shelter.forms import CHOICE_KEY, FormJsonSchema, compile_form
from shelter.operations.limits import check_limits
from shelter.registry import Registry
from shelter.validation import issues

# The namespaces of the hub's own operations. No plugin may take one as its id, so
# discovery skips such a plugin.
HUB_NAMESPACES = frozenset({"connections", "clients", "pairing"})


class Connections(Protocol):
    """What operations need of the connections; the supervisor's roster is it."""

    def plugins(self) -> Mapping[str, str]:
        """The plugin id of every connection the hub knows, running or not, by connection
        id."""
        ...

    def names(self) -> Mapping[str, str]:
        """Every connection the hub knows by id, named as a person reads it: the name its
        owner gave it, else after its plugin and its id."""
        ...

    def active(self) -> list[str]:
        """The connections that run, in the order they were added, then those that are
        starting, in the order they began to start."""
        ...

    def running(self, connection: str) -> Connection[Settings] | None:
        """The connection's object while it runs."""
        ...


class OperationCatalog:
    """The installed plugins' operations and the hub's own. As `hub.catalog` it shows the
    plugins' only: the hub's are reached through `call` alone."""

    def __init__(
        self, plugins: Iterable[Plugin], registry: Registry, connections: Connections
    ) -> None:
        self._registry = registry
        self._connections = connections
        self._plugins: dict[str, Plugin] = {}
        self._specs: dict[str, OperationSpec] = {}
        self._hub: dict[str, OperationSpec] = {}
        types: dict[str, type[Entity[State]]] = {}
        for plugin in plugins:
            if plugin.id in HUB_NAMESPACES:
                raise PluginContractError(f"plugin id {plugin.id!r} is a hub namespace")
            if plugin.id in self._plugins:
                raise PluginContractError(f"two installed plugins have the id {plugin.id!r}")
            self._plugins[plugin.id] = plugin
            for spec in plugin.operations.values():
                # Plugins whose types share an interface share its operations.
                self._specs.setdefault(spec.id, spec)
            for entity in plugin.types:
                above: list[type[Entity[State]]] = [
                    cls for cls in entity.__mro__ if issubclass(cls, Entity) and not cls.helper
                ]
                for cls in above:
                    types.setdefault(cls.type_id, cls)
        self._types = [_type_info(types[type_id]) for type_id in sorted(types)]

    def add_hub(self, specs: Mapping[str, OperationSpec]) -> None:
        self._hub |= specs

    def plugins(self) -> list[PluginInfo]:
        of = self._connections.plugins()
        running = {
            plugin
            for connection, plugin in of.items()
            if self._connections.running(connection) is not None
        }
        active = self._connections.active()
        names = self._connections.names()
        return [
            PluginInfo(
                plugin.id,
                plugin.name,
                plugin.guidance,
                plugin.id in running,
                tuple(connection for connection in active if of.get(connection) == plugin.id),
                {c: names.get(c, plugin.name) for c, owner in of.items() if owner == plugin.id},
            )
            for plugin in sorted(self._plugins.values(), key=lambda plugin: plugin.id)
        ]

    def types(self) -> list[EntityTypeInfo]:
        return list(self._types)

    def operations(self) -> list[OperationSpec]:
        return sorted(self._specs.values(), key=lambda spec: spec.id)

    def spec(self, op: str) -> OperationSpec:
        try:
            return self._specs[op]
        except KeyError:
            raise NotFound(f"no operation {op!r}") from None

    def find(self, op: str) -> OperationSpec:
        hub = self._hub.get(op)
        return hub if hub is not None else self.spec(op)

    def is_hub(self, op: str) -> bool:
        return op in self._hub

    def schema(
        self,
        op: str,
        *,
        caller: Caller | None = None,
        generator: type[GenerateJsonSchema] = GenerateJsonSchema,
    ) -> dict[str, JsonValue]:
        """The argument schema, with `TARGETS_KEY`: the ids of the entities, or of the
        connections, it may target now and `caller` may see. The values and bounds it offers
        are theirs."""
        spec = self.spec(op)
        role: Role = "owner" if caller is None else caller.role
        if role == "guest" and not spec.meta.guests:
            raise PermissionDenied(f"{op} is not allowed for guests")
        targets = self._targets(spec, role)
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

    def _targets(self, spec: OperationSpec, role: Role) -> list[str]:
        """The running entities of its type that `role` sees, or the running connections of
        its plugin."""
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
            if self._registry.entity(info.id) is not None and info.visible_to(role)
        )

    def form(self, op: str, *, caller: Caller | None = None) -> FormSpec:
        spec = self.spec(op)
        schema = self.schema(op, caller=caller, generator=FormJsonSchema)
        del schema[TARGETS_KEY]
        role: Role = "owner" if caller is None else caller.role
        properties = schema.get("properties")
        fields = properties if isinstance(properties, dict) else {}
        for param in [*spec.entities, *spec.one_of]:
            field = fields.get(param)
            if not isinstance(field, dict):
                continue
            # On the property, beside an optional one's `anyOf`: the compiler merges them.
            field[CHOICE_KEY] = True
            if param in spec.entities:
                type_id = spec.entities[param].type_id
                field["enum"] = list[JsonValue](
                    sorted(
                        info.id
                        for info in self._registry.entities(type_id)
                        if info.visible_to(role)
                    )
                )
        return compile_form(schema, name=op)

    def validate(self, call: Call) -> None:
        """A saved call: its target may be down."""
        self.checked(self.spec(call.op), call.target, call.args, "owner")

    def checked(
        self, spec: OperationSpec, target: str, args: Mapping[str, JsonValue], role: Role
    ) -> dict[str, object]:
        """The parsed arguments, once `target` is one the operation may target and every
        entity argument names an entity of its type. A running target's state limits the
        arguments. A guest learns nothing of an entity it may not see: the target and each
        entity argument are checked for it first. Raises `NotFound`, `InvalidArguments` or
        `PermissionDenied`."""
        kwargs = _parsed(spec, args)
        named = {param: str(kwargs[param]) for param in spec.entities}
        if role == "guest":
            seen = [target, *named.values()] if spec.target is not None else [*named.values()]
            self._check_guests(spec.id, seen)
        if self.is_hub(spec.id):
            self._check_namespace(spec, target)
        elif spec.target is None:
            self._check_connection(spec, target, guest=role == "guest")
        else:
            self._check_entity(spec, spec.target.type_id, target, kwargs)
        for param, entity_id in named.items():
            type_id = spec.entities[param].type_id
            record = self._registry.record(entity_id)
            if record is None or type_id not in record.types:
                raise InvalidArguments(f"{spec.id}: {param}={entity_id} is not a {type_id}")
        return kwargs

    def _check_guests(self, op: str, entity_ids: Iterable[str]) -> None:
        """An unknown entity is refused as a hidden one is, so a guest cannot tell them
        apart."""
        for entity_id in entity_ids:
            info = self._registry.info(entity_id)
            if info is None or not info.visible_to("guest"):
                raise PermissionDenied(f"{op}: {entity_id} is not visible to guests")

    def _check_namespace(self, spec: OperationSpec, target: str) -> None:
        namespace = spec.id.partition(".")[0]
        if target != namespace:
            raise NotFound(f"{spec.id} runs on {namespace!r}, not {target!r}")

    def _check_connection(self, spec: OperationSpec, target: str, *, guest: bool = False) -> None:
        plugin = self._connections.plugins().get(target)
        if guest:
            if plugin is None or not self._serves(plugin, spec.id):
                raise PermissionDenied(f"{spec.id}: {target} is not visible to guests")
            return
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


def _type_info(cls: type[Entity[State]]) -> EntityTypeInfo:
    events = tuple(EventInfo(e.type_id, e.model_json_schema()) for e in cls.events)
    return EntityTypeInfo(cls.type_id, events)


def _parsed(spec: OperationSpec, args: Mapping[str, JsonValue]) -> dict[str, object]:
    try:
        parsed = spec.args.model_validate(args)
    except ValidationError as err:
        raise InvalidArguments(f"{spec.id}: {summarize(err, 'arguments')}", issues(err)) from None
    return {name: getattr(parsed, name) for name in spec.params}
