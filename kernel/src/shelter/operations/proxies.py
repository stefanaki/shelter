"""Typed proxies (§4.4): another connection's entity, as an object of its interface's type."""

import inspect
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
from shelter.registry import Registry

# A method that is no operation gets an operation's default timeout.
_METHOD_TIMEOUT = 10.0


class Proxies:
    """The proxies of `hub.get` and `hub.all`, and of a call's entity arguments. A proxy finds
    its entity at each call and runs it as the hub: no role check, no confirmation."""

    def __init__(self, registry: Registry) -> None:
        self._registry = registry
        self._classes: dict[type[Entity[State]], type[EntityProxy]] = {}

    def get[E: Entity[State]](self, cls: type[E], entity_id: str) -> E:
        return self._proxy(self._class(cls), cls, entity_id)

    def all[E: Entity[State]](self, cls: type[E]) -> list[E]:
        """A proxy for every entity of `cls` the registry lists; a subclass counts."""
        proxy_class = self._class(cls)
        return [
            self._proxy(proxy_class, cls, info.id) for info in self._registry.entities(cls.type_id)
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
        self, proxy_class: type["EntityProxy"], cls: type[E], entity_id: str
    ) -> E:
        proxy = proxy_class(entity_id, self._registry)
        # Always true: the proxy class subclasses `cls`. The check gives pyright the type.
        if not isinstance(proxy, cls):
            raise TypeError(f"{type(proxy).__name__} is not a {cls.__name__}")
        return proxy


class EntityProxy:
    """The members that every proxy class has in place of `Entity`'s. It comes before the
    interface in the proxy class's bases, so these win over the interface's."""

    _interface: ClassVar[type[Entity[State]]]

    def __init__(self, entity_id: str, registry: Registry) -> None:
        self._proxied_id = entity_id
        self._proxy_registry = registry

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
        return self._proxied().name

    @property
    def guests(self) -> bool:
        return self._proxied().guests

    @property
    def status(self) -> ReportedStatus | None:
        return self._proxied().status

    @property
    def state(self) -> State:
        return self._proxied().state

    def capture(self) -> Call | None:
        return self._proxied().capture()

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

        def body(namespace: dict[str, object]) -> None:
            namespace["_interface"] = interface
            for name, member in _members(interface).items():
                if isinstance(member, property):
                    namespace[name] = cls._forward_property(name)
                elif inspect.iscoroutinefunction(member):
                    timeout = timeouts.get(name, _METHOD_TIMEOUT)
                    namespace[name] = cls._forward_coroutine(name, timeout)
                else:
                    namespace[name] = cls._forward_function(name)

        # `helper`: the proxy class has no type id of its own, so it lists the interface's
        # types.
        proxy_class = types.new_class(
            f"{interface.__name__}Proxy", (cls, interface), {"helper": True}, body
        )
        if not issubclass(proxy_class, EntityProxy):
            raise TypeError(f"{proxy_class.__name__} is not an EntityProxy")
        return proxy_class

    @staticmethod
    def _forward_coroutine(name: str, timeout: float) -> Callable[..., Awaitable[object]]:
        async def forward(self: EntityProxy, *args: object, **kwargs: object) -> object:
            method = getattr(self._proxied(), name)
            return await bounded(f"{name} on {self.id}", timeout, method(*args, **kwargs))

        forward.__name__ = forward.__qualname__ = name
        return forward

    @staticmethod
    def _forward_function(name: str) -> Callable[..., object]:
        def forward(self: EntityProxy, *args: object, **kwargs: object) -> object:
            method = getattr(self._proxied(), name)
            try:
                return method(*args, **kwargs)
            except ShelterError:
                raise
            except Exception as err:
                raise failed(f"{name} on {self.id}", err) from err

        forward.__name__ = forward.__qualname__ = name
        return forward

    @staticmethod
    def _forward_property(name: str) -> property:
        def read(self: EntityProxy) -> object:
            return getattr(self._proxied(), name)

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
