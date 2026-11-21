"""A running connection's scope: what the kernel gives it, and everything it registered."""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Coroutine, Mapping

import httpx
import shelter_core
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    Locale,
    Plugin,
    PluginContractError,
    Settings,
    Store,
    describe_error,
)

from shelter.advanced import HubAccess, ScopeClients
from shelter.connection_entities import ConnectionEntities
from shelter.db import Database
from shelter.operations import Operations
from shelter.pages import ShownPage, read_pages
from shelter.processes import ConnectionProcesses
from shelter.routes import PluginRoutes, ScopeRoutes
from shelter.state import State
from shelter.video import ConnectionStreams, VideoRegistry

# `stop()` may release devices over the network; it does not hold up a restart for longer.
STOP_TIMEOUT = 10.0

type SaveSettings = Callable[[Mapping[str, object]], Awaitable[Settings]]


class Scope:
    """One attempt at running a connection. It builds the plugin's `Connection`, gives it
    its members, and on `close` undoes everything the connection registered.

    Background work runs in `tasks`, which the supervisor owns: a `spawn` task that raises
    ends the group, and so the attempt.
    """

    def __init__(
        self,
        *,
        connection: str,
        locale: Locale,
        plugin: Plugin,
        settings: Settings,
        state: State,
        operations: Operations,
        http: httpx.AsyncClient,
        store: Store,
        database: Database,
        tasks: asyncio.TaskGroup,
        save_settings: SaveSettings,
        guests: Mapping[str, bool],
        changed: Callable[[], None],
        hub: HubAccess,
        clients: ScopeClients,
        processes: ConnectionProcesses,
        video: VideoRegistry,
        routes: PluginRoutes,
    ) -> None:
        self._connection = connection
        self._locale: Locale = locale
        self._plugin = plugin
        self._operations = operations
        self._http = http
        self._store = store
        self._database = database
        self._tasks = tasks
        self._save_settings = save_settings
        logger = f"shelter.plugins.{plugin.id}"
        self._log = logging.getLogger(
            logger if connection == plugin.id else f"{logger}.{connection}"
        )
        self._entities = ConnectionEntities(connection, plugin, state, guests)
        self._changed = changed
        self._hub = hub
        self._clients = clients
        self._processes = processes
        self._streams = ConnectionStreams(connection, self._entities, video)
        self._plugin_routes = routes
        self._routes = ScopeRoutes(connection, plugin)
        # Per `every` call: "<job name>: <last error>", while it fails.
        self._failing: dict[int, str] = {}
        self._jobs = 0
        self._closed = False
        self._pages: tuple[ShownPage, ...] = ()
        self._pages_stale = False
        # Last: the connection may use every member above in its `__init__`.
        self._instance = plugin.connection(self, settings)

    # -- what the connection uses (shelter_core.Scope) --

    @property
    def connection(self) -> str:
        return self._connection

    @property
    def locale(self) -> Locale:
        return self._locale

    @property
    def log(self) -> logging.Logger:
        return self._log

    @property
    def http(self) -> httpx.AsyncClient:
        return self._http

    @property
    def store(self) -> Store:
        return self._store

    @property
    def entities(self) -> ConnectionEntities:
        return self._entities

    @property
    def hub(self) -> HubAccess:
        return self._hub

    @property
    def clients(self) -> ScopeClients:
        return self._clients

    @property
    def processes(self) -> ConnectionProcesses:
        return self._processes

    @property
    def streams(self) -> ConnectionStreams:
        return self._streams

    @property
    def routes(self) -> ScopeRoutes:
        return self._routes

    def every(
        self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
    ) -> None:
        if seconds <= 0:
            raise PluginContractError(f"{self._connection}: every() needs a positive interval")
        self._check_open()
        name = getattr(job, "__name__", "job")
        self._jobs += 1
        work = self._repeat(seconds, job, self._jobs, name, now)
        self._tasks.create_task(work, name=f"{self._connection}:{name}")

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        try:
            self._check_open()
            self._tasks.create_task(coro)
        except BaseException:
            coro.close()
            raise

    async def save_settings(self, changes: Mapping[str, object]) -> Settings:
        self._check_open()
        return await self._save_settings(changes)

    @property
    def database(self) -> Database:
        """The hub's database, for a plugin shipped with the hub that keeps its own tables."""
        return self._database

    # -- what the kernel uses (shelter.operations.RunningConnection) --

    @property
    def id(self) -> str:
        return self._connection

    @property
    def plugin(self) -> Plugin:
        return self._plugin

    @property
    def instance(self) -> Connection[Settings]:
        return self._instance

    def entity(self, local_id: str) -> Entity | None:
        return self._entities.get(local_id)

    @property
    def failing(self) -> list[str]:
        """`<job>: <error>` for each job that failed on its last run."""
        return list(self._failing.values())

    @property
    def pages(self) -> tuple[ShownPage, ...]:
        """Its pages. After its entities changed, this runs the plugin's `pages()` again; a
        wrong answer then is logged and the last good pages stay."""
        if self._pages_stale and not self._closed:
            self._pages_stale = False
            try:
                self._pages = self._read_pages()
            except Exception as err:
                self._log.warning("its pages failed: %s", describe_error(err), exc_info=True)
        return self._pages

    def publish(self) -> None:
        """The connection has started: its operations can reach it. Entities it adds or
        removes from now on change what clients see. Raises if its pages are wrong."""
        self._pages = self._read_pages()
        self._operations.attach(self)
        self._plugin_routes.attach(self._plugin.id, self._routes)
        self._entities.changed = self._entities_changed

    def _read_pages(self) -> tuple[ShownPage, ...]:
        return read_pages(self._connection, self._plugin, self._instance.pages())

    def _entities_changed(self) -> None:
        # Read when asked, so the plugin's code after `add` has run by then.
        self._pages_stale = True
        self._changed()

    async def close(self) -> None:
        """After its tasks have ended: drop its channels and listeners, stop the connection,
        take it out of the indexes and mark its entities offline."""
        self._closed = True
        # First, so nothing calls into a connection while it stops.
        self._hub.close()
        self._clients.close()
        self._processes.close()
        self._streams.close()
        self._plugin_routes.detach(self._plugin.id, self._routes)
        self._routes.close()
        try:
            async with asyncio.timeout(STOP_TIMEOUT):
                await self._instance.stop()
        except Exception as err:
            self._log.warning("stop failed: %s", describe_error(err), exc_info=True)
        finally:
            self._operations.detach(self._connection)
            self._entities.offline()

    def _check_open(self) -> None:
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")

    async def _repeat(
        self,
        seconds: float,
        job: Callable[[], Awaitable[None]],
        key: int,
        name: str,
        now: bool,
    ) -> None:
        if not now:
            await asyncio.sleep(seconds)
        while True:
            try:
                await job()
                self._failing.pop(key, None)
            except Exception as err:
                if key not in self._failing:
                    self._log.warning("%s failed: %s", name, describe_error(err), exc_info=True)
                self._failing[key] = f"{name}: {describe_error(err)}"
            await asyncio.sleep(seconds)


def hub_database(scope: shelter_core.Scope) -> Database:
    """The hub's database, from the scope a plugin shipped with the hub was built with (§4.7)."""
    if not isinstance(scope, Scope):
        raise PluginContractError("only the hub's own scope reaches its database")
    return scope.database
