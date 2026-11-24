"""A minimal hub for the operation tests: the registry, the operations and the proxies, with
connections that a test starts and stops by hand. Slice 7's supervisor replaces it."""

import logging
from collections.abc import Coroutine, Mapping

import httpx
from shelter.operations import Operations, Proxies
from shelter.registry import EntityRecord, Registry
from shelter_core import (
    ChannelHandler,
    Connection,
    Entity,
    Hub,
    Job,
    Locale,
    Plugin,
    Processes,
    PublicHandler,
    RouteHandler,
    Settings,
    State,
    Store,
)


class TestHost[S: Settings]:
    """The kernel's side of one connection: its entities reach the registry; the members the
    operations never reach are refused."""

    __test__ = False

    def __init__(self, id: str, settings: S, registry: Registry) -> None:
        self.id = id
        self.settings = settings
        self.locale: Locale = "en"
        self.log = logging.getLogger(f"test.{id}")
        self.entities: dict[str, Entity[State]] = {}
        self._registry = registry

    @property
    def http(self) -> httpx.AsyncClient:
        raise NotImplementedError

    @property
    def store(self) -> Store:
        raise NotImplementedError

    @property
    def processes(self) -> Processes:
        raise NotImplementedError

    @property
    def hub(self) -> Hub:
        raise NotImplementedError

    def add(self, entity: Entity[State]) -> None:
        self._registry.add(self.id, entity)
        self.entities[entity.local_id] = entity

    def remove(self, local_id: str) -> None:
        self._registry.remove(f"{self.id}.{local_id}")
        del self.entities[local_id]

    def every(self, seconds: float, job: Job, *, now: bool) -> None:
        raise NotImplementedError

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        raise NotImplementedError

    async def save_settings(self, changes: Mapping[str, object]) -> None:
        raise NotImplementedError

    def channel(self, name: str, handler: ChannelHandler) -> str:
        raise NotImplementedError

    def route(self, path: str, handler: RouteHandler, *, guests: bool, timeout: float) -> None:
        raise NotImplementedError

    def public_route(self, path: str, handler: PublicHandler, *, timeout: float) -> None:
        raise NotImplementedError


class TestHub:
    """Implements `Connections` for `Operations`, as the supervisor will."""

    __test__ = False

    def __init__(self, *plugins: Plugin) -> None:
        self.registry = Registry(lambda: 100.0)
        self.proxies = Proxies(self.registry)
        self.operations = Operations(plugins, self.registry, self, self.proxies)
        self._plugins = {plugin.id: plugin for plugin in plugins}
        self._known: dict[str, str] = {}
        self._running: dict[str, Connection[Settings]] = {}

    def plugins(self) -> Mapping[str, str]:
        return self._known

    def running(self, connection: str) -> Connection[Settings] | None:
        return self._running.get(connection)

    def know(self, connection: str, plugin: str) -> None:
        """A connection that exists but has not started."""
        self._known[connection] = plugin

    async def start[C: Connection[Settings]](self, connection: str, plugin: str, cls: type[C]) -> C:
        description = self._plugins[plugin]
        host = TestHost(connection, description.settings(), self.registry)
        running = description.connection(host)
        assert isinstance(running, cls)
        self.know(connection, plugin)
        await running.start()
        self._running[connection] = running
        self.registry.started(connection)
        return running

    def stop(self, connection: str) -> None:
        del self._running[connection]
        self.registry.stopped(connection)

    def disable(self, connection: str) -> None:
        self._running.pop(connection, None)
        self.registry.disabled(connection)

    def remove(self, connection: str) -> None:
        self._running.pop(connection, None)
        self.registry.forget(connection)
        del self._known[connection]

    def restore(self, record: EntityRecord, value: State) -> None:
        self.registry.restore(record, value, 50.0)
