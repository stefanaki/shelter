import inspect
import math
import types
from collections.abc import Awaitable, Callable
from typing import ClassVar

from shelter_core import (
    Call,
    ConnectionUnavailable,
    Entity,
    EntityHost,
    Event,
    NotFound,
    PluginContractError,
    ReportedStatus,
    ShelterError,
    State,
    entity_operations,
)

from shelter.operations.bounded import bounded, failed
from shelter.operations.in_flight import InFlight
from shelter.registry import Registry


class Proxies:
    """The proxies of `hub.get` and `hub.all`, and of a call's entity arguments. A proxy finds
    its entity at each call and runs it as the hub: no role check, no confirmation.
    `method_timeout` bounds a coroutine method that is no operation, unless the caller of
    `get` gives its own bound."""

    def __init__(
        self, registry: Registry, in_flight: InFlight, *, method_timeout: float = 10.0
    ) -> None:
        self._registry = registry
        self._in_flight = in_flight
        self._method_timeout = method_timeout
        self._classes: dict[type[Entity[State]], type[EntityProxy]] = {}

    def get[E: Entity[State]](
        self, cls: type[E], entity_id: str, *, timeout: float | None = None
    ) -> E:
        """`timeout` bounds each call of a method that is no operation; it must be a finite
        number of seconds above 0, or `PluginContractError`."""
        if timeout is not None and not (math.isfinite(timeout) and timeout > 0):
            raise PluginContractError(f"a proxy's timeout must be seconds above 0, not {timeout}")
        return self._proxy(self._class(cls), cls, entity_id, timeout)

    def all[E: Entity[State]](self, cls: type[E]) -> list[E]:
        """A proxy for every entity of `cls` the registry lists; a subclass counts."""
        proxy_class = self._class(cls)
        return [
            self._proxy(proxy_class, cls, info.id, None)
            for info in self._registry.entities(cls.type_id)
        ]

    def _class(self, cls: type[Entity[State]]) -> type["EntityProxy"]:
        if cls.helper:
            raise PluginContractError(f"{cls.__name__} is a helper, not an entity type")
        proxy_class = self._classes.get(cls)
        if proxy_class is None:
            proxy_class = EntityProxy.subclass(cls)
            self._classes[cls] = proxy_class
        return proxy_class

    def _proxy[E: Entity[State]](
        self,
        proxy_class: type["EntityProxy"],
        cls: type[E],
        entity_id: str,
        timeout: float | None,
    ) -> E:
        bound = self._method_timeout if timeout is None else timeout
        proxy = proxy_class(entity_id, self._registry, self._in_flight, bound)
        # Always true: the proxy class subclasses `cls`. The check gives pyright the type.
        if not isinstance(proxy, cls):
            raise TypeError(f"{type(proxy).__name__} is not a {cls.__name__}")
        return proxy


class EntityProxy:
    """The members that every proxy class has in place of `Entity`'s. It comes before the
    interface in the proxy class's bases, and the proxy class forwards none of these names,
    so they win over an entity class that overrides them."""

    _interface: ClassVar[type[Entity[State]]]

    def __init__(
        self, entity_id: str, registry: Registry, in_flight: InFlight, method_timeout: float
    ) -> None:
        self._proxied_id = entity_id
        self._proxy_registry = registry
        self._proxy_in_flight = in_flight
        self._proxy_method_timeout = method_timeout

    def __repr__(self) -> str:
        return f"<{type(self).__name__} {self._proxied_id}>"

    @property
    def id(self) -> str:
        return self._proxied_id

    @property
    def connection(self) -> str:
        return self._proxied_id.rpartition(".")[0]

    @property
    def local_id(self) -> str:
        return self._proxied_id.rpartition(".")[2]

    @property
    def name(self) -> str:
        return self._read("name", lambda entity: entity.name)

    @property
    def guests(self) -> bool:
        return self._read("guests", lambda entity: entity.guests)

    @property
    def status(self) -> ReportedStatus | None:
        return self._read("status", lambda entity: entity.status)

    @property
    def state(self) -> State:
        return self._read("state", lambda entity: entity.state)

    @state.setter
    def state(self, state: State) -> None:
        raise self._not_its_own("state")

    def capture(self) -> Call | None:
        return self._read("capture", lambda entity: entity.capture())

    def update(self, **changes: object) -> None:
        raise self._not_its_own("update")

    def offline(self) -> None:
        raise self._not_its_own("offline")

    def emit(self, event: Event) -> None:
        raise self._not_its_own("emit")

    def attach(self, connection: str, host: EntityHost, *, restored: State | None = None) -> None:
        raise self._not_its_own("attach")

    def detach(self) -> None:
        raise self._not_its_own("detach")

    def _proxied(self) -> Entity[State]:
        """The entity object now: its connection builds it again on each start."""
        entity_id = self._proxied_id
        entity = self._proxy_registry.entity(entity_id)
        if entity is None and self._proxy_registry.record(entity_id) is not None:
            raise ConnectionUnavailable(
                f"{entity_id}: connection {self.connection!r} is not running"
            )
        if entity is None:
            raise NotFound(f"no entity {entity_id!r}")
        if not isinstance(entity, self._interface):
            raise NotFound(f"{entity_id} is not a {self._interface.type_id}")
        return entity

    def _read[T](self, member: str, read: Callable[[Entity[State]], T]) -> T:
        """`read` of the entity now, with a plugin's error in the core hierarchy."""
        entity = self._proxied()
        try:
            return read(entity)
        except ShelterError:
            raise
        except Exception as err:
            raise failed(f"{member} on {self._proxied_id}", err) from err

    def _not_its_own(self, member: str) -> PluginContractError:
        return PluginContractError(
            f"{self._proxied_id}: {member} is for its own connection, not a proxy"
        )

    @classmethod
    def subclass(cls, interface: type[Entity[State]]) -> type["EntityProxy"]:
        """A proxy class of `interface`: its public methods and properties forward to the
        entity."""
        timeouts = {
            spec.method: spec.meta.timeout for spec in entity_operations(interface).values()
        }
        members = _members(interface)
        if taken := sorted(name for name in members if _is_proxy_only(name)):
            raise PluginContractError(
                f"{interface.__name__}: a proxy has its own {', '.join(taken)}"
            )

        def body(namespace: dict[str, object]) -> None:
            namespace["_interface"] = interface
            for name, member in members.items():
                if hasattr(EntityProxy, name):
                    continue
                if isinstance(member, property):
                    namespace[name] = cls._forward_property(name)
                elif inspect.iscoroutinefunction(member):
                    namespace[name] = cls._forward_coroutine(name, timeouts.get(name))
                else:
                    namespace[name] = cls._forward_function(name)

        # `helper`: the proxy class has no type id of its own, so it lists the interface's
        # types.
        proxy_class = types.new_class(
            f"{interface.__name__}Proxy", (cls, interface), {"helper": True}, body
        )
        if abstract := sorted(getattr(proxy_class, "__abstractmethods__", ())):
            raise PluginContractError(
                f"{interface.__name__}: a proxy forwards only public members, so "
                f"{', '.join(abstract)} cannot be abstract"
            )
        if not issubclass(proxy_class, EntityProxy):
            raise TypeError(f"{proxy_class.__name__} is not an EntityProxy")
        return proxy_class

    @staticmethod
    def _forward_coroutine(
        name: str, operation_timeout: float | None
    ) -> Callable[..., Awaitable[object]]:
        """`operation_timeout`: the operation's own bound; None for a method that is no
        operation, which the proxy's method timeout bounds."""

        async def forward(self: EntityProxy, *args: object, **kwargs: object) -> object:
            method = getattr(self._proxied(), name)
            timeout = self._proxy_method_timeout if operation_timeout is None else operation_timeout
            call = self._proxy_in_flight.run(self.connection, method(*args, **kwargs))
            return await bounded(f"{name} on {self.id}", timeout, call)

        forward.__name__ = forward.__qualname__ = name
        return forward

    @staticmethod
    def _forward_function(name: str) -> Callable[..., object]:
        def forward(self: EntityProxy, *args: object, **kwargs: object) -> object:
            return self._read(name, lambda entity: getattr(entity, name)(*args, **kwargs))

        forward.__name__ = forward.__qualname__ = name
        return forward

    @staticmethod
    def _forward_property(name: str) -> property:
        def read(self: EntityProxy) -> object:
            return self._read(name, lambda entity: getattr(entity, name))

        return property(read)


def _members(cls: type[Entity[State]]) -> dict[str, object]:
    """The public functions and properties of `cls` and the classes above it, up to
    `Entity`, by name. A subclass's member replaces the one it overrides."""
    members: dict[str, object] = {}
    for klass in reversed(cls.__mro__):
        if klass in Entity.__mro__:
            continue
        for name, member in vars(klass).items():
            if name.startswith("_"):
                continue
            if inspect.isfunction(member) or isinstance(member, property):
                members[name] = member
    return members


def _is_proxy_only(name: str) -> bool:
    """A member of the proxy that `Entity` lacks would hide the interface's own."""
    return hasattr(EntityProxy, name) and not hasattr(Entity, name)
