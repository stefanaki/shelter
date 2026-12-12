import asyncio
import logging
from collections.abc import Awaitable, Callable, Coroutine, Mapping
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType

import httpx
from shelter_core import (
    ChannelHandler,
    Clients,
    Connection,
    ConnectionUnavailable,
    Entity,
    Job,
    Locale,
    Plugin,
    PluginContractError,
    PublicHandler,
    RouteHandler,
    Settings,
    State,
    Store,
    describe_error,
)

from shelter.channels import Channels
from shelter.db import Stores
from shelter.operations import InFlight, Operations, Proxies
from shelter.processes import ConnectionProcesses, ProcessRunner
from shelter.registry import Registry
from shelter.routes import ConnectionRoutes, Routes
from shelter.supervisor.door import HubDoor
from shelter.tasks import cancelling

# `stop()` may release devices over the network; it does not hold up a restart for longer.
STOP_TIMEOUT = 10.0

type SaveSettings = Callable[[Mapping[str, object]], Awaitable[Settings]]


@dataclass(frozen=True, slots=True)
class HostParts:
    """The hub's parts that every connection's host uses."""

    registry: Registry
    proxies: Proxies
    operations: Operations
    in_flight: InFlight
    channels: Channels
    routes: Routes
    clients: Clients
    stores: Stores
    http: httpx.AsyncClient
    runner: ProcessRunner
    # A connection's processes keep their files in its own directory under each of these.
    processes_dir: Path
    processes_data_dir: Path
    locale: Locale
    public_url: str | None


class Host:
    """Builds the plugin's `Connection` with itself as its host. Background work runs in
    `tasks`, which the supervisor owns: a `spawn` task that raises ends the group, and so the
    attempt."""

    def __init__(
        self,
        connection: str,
        plugin: Plugin,
        settings: Settings,
        parts: HostParts,
        *,
        tasks: asyncio.TaskGroup,
        save_settings: SaveSettings,
        health_changed: Callable[[], None],
    ) -> None:
        self._id = connection
        self._plugin = plugin
        self._settings = settings
        self._parts = parts
        self._tasks = tasks
        self._save_settings = save_settings
        self._health_changed = health_changed
        logger = f"shelter.plugins.{plugin.id}"
        self._log = logging.getLogger(
            logger if connection == plugin.id else f"{logger}.{connection}"
        )
        self._store = parts.stores.store(connection)
        self._processes = ConnectionProcesses(
            parts.runner,
            connection,
            directory=parts.processes_dir / connection,
            data_directory=parts.processes_data_dir / connection,
        )
        self._door = HubDoor(
            connection,
            registry=parts.registry,
            proxies=parts.proxies,
            operations=parts.operations,
            clients=parts.clients,
            public_url=parts.public_url,
        )
        self._routes = ConnectionRoutes(connection)
        self._detach_routes = parts.routes.attach(connection, self._routes)
        self._channel_removers: list[Callable[[], None]] = []
        self._entities: dict[str, Entity[State]] = {}
        # Per `every` call: "<job name>: <last error>", while it fails.
        self._failing: dict[int, str] = {}
        self._jobs = 0
        self._closed = False
        self._connection: Connection[Settings] | None = None
        parts.in_flight.started(connection)

    def build(self) -> Connection[Settings]:
        """The plugin's connection, which may use every member of its host in `__init__`."""
        self._connection = self._plugin.connection(self)
        return self._connection

    @property
    def connection(self) -> Connection[Settings]:
        if self._connection is None:
            raise RuntimeError(f"{self._id}: its connection is not built yet")
        return self._connection

    @property
    def closed(self) -> bool:
        """It is stopping or has stopped."""
        return self._closed

    @property
    def failing(self) -> list[str]:
        """`<job>: <error>` for each job that failed on its last run."""
        return list(self._failing.values())

    # The members of `ConnectionHost`.

    @property
    def id(self) -> str:
        return self._id

    @property
    def settings(self) -> Settings:
        return self._settings

    @property
    def locale(self) -> Locale:
        return self._parts.locale

    @property
    def log(self) -> logging.Logger:
        return self._log

    @property
    def http(self) -> httpx.AsyncClient:
        return self._parts.http

    @property
    def entities(self) -> Mapping[str, Entity[State]]:
        return MappingProxyType(self._entities)

    @property
    def store(self) -> Store:
        return self._store

    @property
    def processes(self) -> ConnectionProcesses:
        return self._processes

    @property
    def hub(self) -> HubDoor:
        return self._door

    def add(self, entity: Entity[State]) -> None:
        self._check_open()
        if type(entity) not in self._plugin.types:
            raise PluginContractError(
                f"{self._id}: {entity.type_id} is not one of plugin {self._plugin.id}'s types"
            )
        self._parts.registry.add(self._id, entity)
        self._entities[entity.local_id] = entity

    def remove(self, local_id: str) -> None:
        self._check_open()
        if self._entities.pop(local_id, None) is not None:
            self._parts.registry.remove(f"{self._id}.{local_id}")

    def every(self, seconds: float, job: Job, *, now: bool) -> None:
        if seconds <= 0:
            raise PluginContractError(f"{self._id}: every() needs a positive interval")
        self._check_open()
        name = getattr(job, "__name__", "job")
        self._jobs += 1
        work = self._repeat(seconds, job, self._jobs, name, now)
        self._tasks.create_task(work, name=f"{self._id}:{name}")

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        try:
            self._check_open()
            self._tasks.create_task(coro)
        except BaseException:
            coro.close()
            raise

    async def save_settings(self, changes: Mapping[str, object]) -> None:
        self._check_open()
        self._settings = await self._save_settings(changes)

    def channel(self, name: str, handler: ChannelHandler) -> str:
        self._check_open()
        if not name:
            raise PluginContractError(f"{self._id}: a channel needs a name")
        channel = f"{self._id}.{name}"
        self._channel_removers.append(self._parts.channels.register(channel, handler))
        return channel

    def route(self, path: str, handler: RouteHandler, *, guests: bool, timeout: float) -> None:
        self._check_open()
        self._routes.add(path, handler, guests=guests, timeout=timeout)

    def public_route(self, path: str, handler: PublicHandler, *, timeout: float) -> None:
        self._check_open()
        self._routes.add_public(path, handler, timeout=timeout)

    # The supervisor's.

    async def sweep(self) -> None:
        """Stop the processes its start no longer asks for. A failure does not stop it."""
        try:
            await self._processes.sweep()
        except Exception as err:
            self._log.warning("stopping old processes failed: %s", describe_error(err))

    async def close(self) -> None:
        """After its tasks have ended: drop its watchers, channels and routes, end the calls
        under way into it, stop the connection, and leave its entities offline."""
        self._closed = True
        # First, so nothing calls into a connection while it stops.
        self._door.close()
        self._detach_routes()
        for remove in self._channel_removers:
            remove()
        self._processes.close()
        try:
            await self._end_calls()
            if self._connection is not None:
                async with asyncio.timeout(STOP_TIMEOUT):
                    await self._connection.stop()
        except Exception as err:
            self._log.warning("stop failed: %s", describe_error(err), exc_info=True)
        finally:
            self._parts.registry.stopped(self._id)

    async def _end_calls(self) -> None:
        """A call that does not end when cancelled does not hold up the stop for longer."""
        try:
            async with asyncio.timeout(STOP_TIMEOUT):
                await self._parts.in_flight.stopped(self._id)
        except TimeoutError:
            self._log.warning("calls under way did not end within %g s", STOP_TIMEOUT)

    def _check_open(self) -> None:
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._id!r} has stopped")

    async def _repeat(self, seconds: float, job: Job, key: int, name: str, now: bool) -> None:
        if not now:
            await asyncio.sleep(seconds)
        while True:
            try:
                await job()
                if self._failing.pop(key, None) is not None:
                    self._health_changed()
            except Exception as err:
                if cancelling():
                    # The job raised while it was cancelled: the connection is stopping.
                    raise asyncio.CancelledError from err
                if key not in self._failing:
                    self._log.warning("%s failed: %s", name, describe_error(err), exc_info=True)
                problem = f"{name}: {describe_error(err)}"
                if self._failing.get(key) != problem:
                    self._failing[key] = problem
                    self._health_changed()
            await asyncio.sleep(seconds)
