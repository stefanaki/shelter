"""A running connection's scope: what the kernel gives it, and everything it registered."""

import asyncio
import dataclasses
import logging
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping

import httpx
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    EntityType,
    Plugin,
    PluginContractError,
    Settings,
    Store,
    describe_error,
)

from shelter.advanced import HubAccess, ScopeClients
from shelter.operations import Operations
from shelter.processes import ConnectionProcesses
from shelter.state import State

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
        plugin: Plugin,
        settings: Settings,
        state: State,
        operations: Operations,
        http: httpx.AsyncClient,
        store: Store,
        tasks: asyncio.TaskGroup,
        save_settings: SaveSettings,
        guests: Mapping[str, bool],
        changed: Callable[[], None],
        hub: HubAccess,
        clients: ScopeClients,
        processes: ConnectionProcesses,
    ) -> None:
        self._connection = connection
        self._plugin = plugin
        self._operations = operations
        self._http = http
        self._store = store
        self._tasks = tasks
        self._save_settings = save_settings
        logger = f"shelter.plugins.{plugin.id}"
        self._log = logging.getLogger(
            logger if connection == plugin.id else f"{logger}.{connection}"
        )
        self._entities = _Entities(connection, plugin, state, guests)
        self._changed = changed
        self._hub = hub
        self._clients = clients
        self._processes = processes
        # Per `every` call: "<job name>: <last error>", while it fails.
        self._failing: dict[int, str] = {}
        self._jobs = 0
        self._closed = False
        # Last: the connection may use every member above in its `__init__`.
        self._instance = plugin.connection(self, settings)

    # -- what the connection uses (shelter_core.Scope) --

    @property
    def connection(self) -> str:
        return self._connection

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
    def entities(self) -> "_Entities":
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

    def publish(self) -> None:
        """The connection has started: its operations can reach it. Entities it adds or
        removes from now on change what clients see."""
        self._operations.attach(self)
        self._entities.changed = self._changed

    async def close(self) -> None:
        """After its tasks have ended: drop its channels and listeners, stop the connection,
        take it out of the indexes and mark its entities offline."""
        self._closed = True
        # First, so nothing calls into a connection while it stops.
        self._hub.close()
        self._clients.close()
        self._processes.close()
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


class _Entities:
    """A connection's entities. `guests` holds the owner's visibility overrides (D10)."""

    def __init__(
        self, connection: str, plugin: Plugin, state: State, guests: Mapping[str, bool]
    ) -> None:
        self._connection = connection
        self._plugin = plugin
        self._state = state
        self._guests = dict(guests)
        # The plugin's own visibility for each entity, before the owner's override.
        self._defaults: dict[str, bool] = {}
        self._owned: dict[str, Entity] = {}
        self.changed: Callable[[], None] = _nothing

    def add[T: EntityType](
        self,
        local_id: str,
        type: type[T],
        name: str,
        *,
        capabilities: Iterable[str] = (),
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
    ) -> "_Handle[T]":
        if not type.contract and type not in self._plugin.types:
            raise PluginContractError(
                f"{self._connection}: entity type {type.type_name()} is not in the plugin's types"
            )
        self._owned[local_id] = Entity.create(
            self._connection,
            self._plugin.id,
            local_id,
            type,
            name,
            capabilities,
            options,
            self._guests.get(local_id, guests),
        )
        self._defaults[local_id] = guests
        self.changed()
        return _Handle[T](self, local_id)

    def __getitem__(self, local_id: str) -> "_Handle[EntityType]":
        self.require(local_id)
        return _Handle[EntityType](self, local_id)

    def override(self, local_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity; None restores the plugin's."""
        if guests is None:
            self._guests.pop(local_id, None)
        else:
            self._guests[local_id] = guests
        entity = self._owned.get(local_id)
        if entity is not None:
            visible = self._defaults[local_id] if guests is None else guests
            self._owned[local_id] = dataclasses.replace(entity, guests=visible)

    def remove(self, local_id: str) -> None:
        self._defaults.pop(local_id, None)
        entity = self._owned.pop(local_id, None)
        if entity is not None:
            self._state.forget(entity.id)
            self.changed()

    def get(self, local_id: str) -> Entity | None:
        return self._owned.get(local_id)

    def all(self) -> list[Entity]:
        return list(self._owned.values())

    def require(self, local_id: str) -> Entity:
        entity = self._owned.get(local_id)
        if entity is None:
            raise PluginContractError(f"{self._connection}: no entity {local_id!r}")
        return entity

    @property
    def state(self) -> State:
        return self._state

    def offline(self) -> None:
        for entity in self._owned.values():
            self._state.offline(entity.id)


def _nothing() -> None:
    pass


class _Handle[T: EntityType]:
    """Looks its entity up on every use, so a handle to a removed entity fails."""

    def __init__(self, entities: _Entities, local_id: str) -> None:
        self._entities = entities
        self._local_id = local_id

    @property
    def entity(self) -> Entity:
        return self._entities.require(self._local_id)

    def set(self, value: T) -> None:
        entity = self.entity
        if not isinstance(value, entity.type):
            raise PluginContractError(
                f"{entity.id}: a {type(value).type_name()} value for a {entity.type.type_name()}"
            )
        self._entities.state.set(entity.id, value)

    def update(self, **changes: object) -> None:
        self._entities.state.update(self.entity.id, changes)

    def offline(self) -> None:
        self._entities.state.offline(self.entity.id)
