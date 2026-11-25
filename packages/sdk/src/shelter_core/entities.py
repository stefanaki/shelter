"""Entities: objects with a typed state that emit typed events."""

from abc import ABC
from collections.abc import Iterable
from types import get_original_bases
from typing import ClassVar, Generic, Protocol, TypeVar, get_args, get_origin

from pydantic import ValidationError

from shelter_core.call import Call
from shelter_core.errors import PluginContractError
from shelter_core.events import Event
from shelter_core.state import ReportedStatus, State
from shelter_core.type_ids import type_id


class EntityHost(Protocol):
    """What an entity reports to once its connection adds it: the kernel's registry."""

    def state_changed(
        self, entity_id: str, state: State | None, status: ReportedStatus
    ) -> None: ...

    def event_emitted(self, entity_id: str, event: Event) -> None: ...


# Covariant, so the kernel and the hub door hold a `Light` as an `Entity[State]`.
S = TypeVar("S", bound=State, covariant=True)


# Abstract, so an interface's abstract operations must be implemented.
class Entity(ABC, Generic[S]):  # noqa: UP046 (PEP 695 syntax cannot declare variance)
    """Base class of an entity type, given its state model: `class Light(Entity[LightState])`.

    Class keywords: `package` (default: from the module, `shelter_<package>`), `type_name`
    (default: the class name in snake case), `events` (the events it emits besides those of
    the classes above it) and `helper`.

    A `helper` class only shares code with its subclasses: it has no type id of its own, is
    in none of their `types`, and is never an entity. Its operations take the id of the type
    nearest below it.
    """

    type_id: ClassVar[str]
    types: ClassVar[tuple[str, ...]] = ()
    events: ClassVar[tuple[type[Event], ...]] = ()
    state_model: ClassVar[type[State]] = State
    # `Entity` itself is no type either.
    helper: ClassVar[bool] = True
    _own_events: ClassVar[tuple[type[Event], ...]] = ()

    def __init_subclass__(
        cls,
        *,
        package: str | None = None,
        type_name: str | None = None,
        events: Iterable[type[Event]] = (),
        helper: bool = False,
    ) -> None:
        super().__init_subclass__()
        if helper and (package is not None or type_name is not None):
            raise PluginContractError(f"{cls.__name__}: a helper has no type id to name")
        cls.helper = helper
        if not helper:
            cls.type_id = type_id(cls, package=package, type_name=type_name)
        cls.state_model = _state_model(cls) or cls.state_model
        cls._own_events = tuple(events)
        entity_classes: list[type[Entity[State]]] = [
            c for c in cls.__mro__ if issubclass(c, Entity)
        ]
        cls.types = tuple(c.type_id for c in entity_classes if not c.helper)
        cls.events = tuple(
            dict.fromkeys(e for c in reversed(entity_classes) for e in c._own_events)
        )

    def __init__(self, local_id: str, *, name: str, guests: bool = False) -> None:
        if type(self).helper:
            raise PluginContractError(f"{type(self).__name__} is a helper, not an entity type")
        if not local_id or "." in local_id:
            raise PluginContractError(
                f"{self.type_id}: local id {local_id!r} must be non-empty and have no dots"
            )
        self._local_id = local_id
        self._name = name
        self._guests = guests
        self._connection: str | None = None
        self._host: EntityHost | None = None
        self._state: S | None = None
        self._status: ReportedStatus | None = None

    @property
    def local_id(self) -> str:
        return self._local_id

    @property
    def connection(self) -> str | None:
        """The connection that added it; None before. An entity is added once, so a detached
        one keeps it."""
        return self._connection

    @property
    def id(self) -> str:
        if self._connection is None:
            raise PluginContractError(
                f"{self.type_id} {self._local_id!r}: no connection has added it"
            )
        return f"{self._connection}.{self._local_id}"

    @property
    def name(self) -> str:
        return self._name

    @property
    def guests(self) -> bool:
        """The plugin's default; the owner may override it."""
        return self._guests

    @property
    def status(self) -> ReportedStatus | None:
        """None until the first state or `offline()`."""
        return self._status

    @property
    def state(self) -> S:
        if self._state is None:
            raise PluginContractError(f"{self.type_id} {self._local_id!r}: no state yet")
        return self._state

    # A covariant `S` as a parameter is unsound through an `Entity[State]`; the check at run
    # time covers that, and the type still refuses another model on the entity's own class.
    @state.setter
    def state(self, state: S) -> None:  # pyright: ignore[reportGeneralTypeIssues]
        self._check_model(state)
        if self._status == "live" and state == self._state:
            return
        self._state = state
        self._status = "live"
        self._report()

    def update(self, **changes: object) -> None:
        """Merge `changes` into the state. `None` is a value, not "unchanged"."""
        current = self.state
        try:
            merged = type(current).model_validate(current.model_dump() | changes)
        except ValidationError as err:
            raise PluginContractError(f"{self.type_id} {self._local_id!r}: {err}") from None
        self.state = merged

    def offline(self) -> None:
        """The device is unreachable. The last state stays."""
        if self._status == "offline":
            return
        self._status = "offline"
        self._report()

    def emit(self, event: Event) -> None:
        """An event emitted while no connection holds the entity goes nowhere."""
        if type(event) not in self.events:
            raise PluginContractError(
                f"{self.type_id}: {type(event).type_id} is not one of its events"
            )
        if self._host is not None:
            self._host.event_emitted(self.id, event)

    def capture(self) -> Call | None:
        """The call that would bring the entity back to its state now, for "add as it is" in
        the automation editor. None when the type has none."""
        return None

    def attach(self, connection: str, host: EntityHost, *, restored: S | None = None) -> None:
        """The kernel calls it when the entity's connection adds it. `restored` is the last
        state the hub knew: an entity without a state of its own starts from it, so `update`
        merges into it, and reports nothing until the plugin sets or updates it."""
        if self._connection is not None:
            raise PluginContractError(f"{self.id}: already added to a connection")
        if restored is not None and self._state is None:
            self._check_model(restored)
            self._state = restored
        self._connection = connection
        self._host = host
        self._report()

    def detach(self) -> None:
        """The kernel calls it when the entity's connection removes it or stops."""
        self._host = None

    def _check_model(self, state: State) -> None:
        if not isinstance(state, self.state_model):
            raise PluginContractError(
                f"{self.type_id}: a {type(state).__name__} is not a {self.state_model.__name__}"
            )

    def _report(self) -> None:
        if self._host is not None and self._status is not None:
            self._host.state_changed(self.id, self._state, self._status)


def _state_model(cls: type) -> type[State] | None:
    """The state model in the bases as written: `LightState` from `Entity[LightState]`, and
    the bound `PlayerState` from `Entity[S]` in `class Player[S: PlayerState]`."""
    for base in get_original_bases(cls):
        origin = get_origin(base)
        if isinstance(origin, type) and issubclass(origin, Entity):
            argument: object = get_args(base)[0]
            if isinstance(argument, TypeVar):
                argument = argument.__bound__
            if isinstance(argument, type) and issubclass(argument, State):
                return argument
    return None
