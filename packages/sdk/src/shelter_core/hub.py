from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from pydantic import JsonValue
from pydantic.json_schema import GenerateJsonSchema

from shelter_core.call import Call
from shelter_core.caller import Caller, Role
from shelter_core.entities import Entity
from shelter_core.events import Event
from shelter_core.form_spec import FormSpec
from shelter_core.specs import OperationSpec
from shelter_core.state import EntityStatus, State

# The key of `Catalog.schema` that lists the ids of what an operation may target now.
TARGETS_KEY = "x-shelter-targets"


@dataclass(frozen=True, slots=True)
class EntityState:
    """An entity's state as the registry holds it. `value` is None before its first state."""

    value: State | None
    status: EntityStatus
    at: float


@dataclass(frozen=True, slots=True)
class StateChanged:
    """`old` is None when the registry had no state for the entity."""

    entity: str
    old: EntityState | None
    new: EntityState


@dataclass(frozen=True, slots=True)
class EventEmitted:
    entity: str
    event: Event


@dataclass(frozen=True, slots=True)
class EntityAdded:
    entity: str


@dataclass(frozen=True, slots=True)
class EntityRemoved:
    entity: str


@dataclass(frozen=True, slots=True)
class EntityInfo:
    """An entity as the registry knows it, also while its connection is down. `types` are
    its type ids, most specific first; `guests` is its visibility after the owner's
    override."""

    id: str
    connection: str
    name: str
    types: tuple[str, ...]
    guests: bool

    def visible_to(self, role: Role) -> bool:
        """An owner sees every entity, a guest those for guests."""
        return role == "owner" or self.guests


@dataclass(frozen=True, slots=True)
class PluginInfo:
    """An installed plugin. `running`: one of its connections runs now. `connections`: those
    that run now, in the order they were added, then those that are starting, in the order
    they began to start. So a plugin that makes sense only once starts only as the first of
    them, and refuses in `start()` otherwise. `names`: each of its connections the hub keeps,
    running or not, by id, as a person reads it: the name its owner gave it, else its
    plugin's name and the rest of its id ("TP-Link Tapo · Desk")."""

    id: str
    name: str
    guidance: str
    running: bool
    connections: tuple[str, ...]
    names: Mapping[str, str]


@dataclass(frozen=True, slots=True)
class EventInfo:
    """An event type: its type id and the JSON Schema of its fields."""

    id: str
    schema: Mapping[str, JsonValue]


@dataclass(frozen=True, slots=True)
class EntityTypeInfo:
    """An entity type and the events its entities emit: its own and those of the types
    above it."""

    id: str
    events: tuple[EventInfo, ...]


type Change = StateChanged | EventEmitted | EntityAdded | EntityRemoved
type Watcher = Callable[[Change], None]


class Catalog(Protocol):
    """Every installed plugin's operations, known also while their connections are down."""

    def plugins(self) -> list[PluginInfo]:
        """Every installed plugin, sorted by id, with its guidance for the agent."""
        ...

    def types(self) -> list[EntityTypeInfo]:
        """Every entity type that an installed plugin's types are or extend, sorted by id,
        with its events."""
        ...

    def operations(self) -> list[OperationSpec]:
        """Every plugin's operations, sorted by id; the hub's own are not among them."""
        ...

    def spec(self, op: str) -> OperationSpec:
        """Raises `NotFound`."""
        ...

    def schema(
        self,
        op: str,
        *,
        caller: Caller | None = None,
        generator: type[GenerateJsonSchema] = GenerateJsonSchema,
    ) -> dict[str, JsonValue]:
        """The operation's argument schema as a person fills it in, with `TARGETS_KEY`: the
        entities or connections it may target now that `caller` may see; by default the hub,
        which sees all. `generator` writes the argument model's schema. Raises `NotFound`,
        and `PermissionDenied` for a guest and an operation that is not for guests."""
        ...

    def form(self, op: str, *, caller: Caller | None = None) -> FormSpec:
        """The operation's arguments as a form a person fills in, from `schema`: an entity
        argument and a `OneOf` argument are choices, of the entities of its type and of the
        values its targets offer, even of one or none. Raises as `schema` does."""
        ...

    def validate(self, call: Call) -> None:
        """Check a call without running it: the operation, its target and its arguments. A
        target whose connection is down passes once the arguments parse. Raises `NotFound`
        or `InvalidArguments`."""
        ...


@dataclass(frozen=True, slots=True)
class PairedClient:
    id: str
    name: str
    role: Role


class Clients(Protocol):
    def paired(self) -> list[PairedClient]:
        """In the order they paired."""
        ...

    def watch_revoked(self, watcher: Callable[[str], None]) -> Callable[[], None]:
        """Call `watcher(client id)` when a client is unpaired. Returns the remover."""
        ...


class Hub(Protocol):
    """The home as one connection sees it. Its watchers end when the connection stops."""

    @property
    def public_url(self) -> str | None:
        """`[hub] public_url`, for a link that leaves the home, such as an OAuth redirect."""
        ...

    @property
    def catalog(self) -> Catalog: ...

    @property
    def clients(self) -> Clients: ...

    def state(self, entity_id: str) -> EntityState | None:
        """The registry's state of any entity: the restored one while its connection is
        down. None for an entity it does not know."""
        ...

    def entities(self, type: type[Entity[State]] | None = None) -> list[EntityInfo]:
        """Every entity of `type` (a subclass counts), or every entity, also those whose
        connection is down."""
        ...

    def sees(self, role: Role, entity_id: str) -> bool:
        """Whether a client of `role` sees the entity: it is listed, and a guest sees it
        only if it is for guests. False for an entity that is not listed, so a guest cannot
        tell a hidden one from one that is not there. Only `call` checks its caller: a
        route, a channel or a proxy call that acts for a client asks this first."""
        ...

    def get[E: Entity[State]](
        self, type: type[E], entity_id: str, *, timeout: float | None = None
    ) -> E:
        """A proxy to another connection's entity. It finds the entity at each call, and
        raises `ConnectionUnavailable` while the entity's connection is down. Its calls run
        as the hub: an owner, with no confirmation. An operation keeps its own bound;
        `timeout` bounds each call of a method that is no operation (default 10 s); one that
        is not a finite number of seconds above 0 raises `PluginContractError`."""
        ...

    def all[E: Entity[State]](self, type: type[E]) -> list[E]:
        """A proxy for every entity of `type`; a subclass counts."""
        ...

    def watch(
        self,
        watcher: Watcher,
        *,
        type: type[Entity[State]] | None = None,
        entity: str | None = None,
    ) -> Callable[[], None]:
        """Call `watcher` on each change of an entity of `type`, or of the entity `entity`,
        or of any entity. It runs on every change, so it must be cheap. Returns the
        remover."""
        ...

    async def call(
        self,
        target: str,
        op: str,
        args: Mapping[str, JsonValue] | None = None,
        *,
        caller: Caller | None = None,
        confirmed: bool = False,
    ) -> object:
        """Run an operation by name through the one entry point, as `caller`; by default
        the hub, an owner named after the connection."""
        ...
