"""The supervisor (§5.1): stored connections to running ones. The owner adds, changes,
disables and removes connections here; each change reaches the running hub at once."""

import asyncio
import logging
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

import httpx
from pydantic import JsonValue
from shelter_core import (
    Clients,
    Connection,
    Entity,
    InvalidArguments,
    NotFound,
    Plugin,
    Settings,
    State,
    describe_error,
)

from shelter.config import HubSettings
from shelter.db import ConnectionRows, Database, LastStates, StoredConnection, Stores
from shelter.operations import Operations, Proxies
from shelter.processes import NoProcesses, ProcessRunner, stop_except
from shelter.registry import Persister, Registry
from shelter.supervisor.backoff import Backoff
from shelter.supervisor.health import Health, RunStatus
from shelter.supervisor.host import HostParts
from shelter.supervisor.rows import check_id, keep_secrets, suggest_id, validated
from shelter.supervisor.supervised import Supervised

log = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class ConnectionInfo:
    id: str
    plugin: str
    enabled: bool
    status: RunStatus
    # Why it is in `error`.
    problem: str | None = None
    # As stored, secrets in clear; for the owner's view, which hides them.
    settings: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue], repr=False)
    # Local entity id -> the owner's guest visibility override.
    guests: Mapping[str, bool] = field(default_factory=dict[str, bool])


class Supervisor:
    """It implements `shelter.operations.Connections`, so it builds the operations, and the
    proxies they share with every connection's hub door."""

    def __init__(
        self,
        plugins: Sequence[Plugin],
        database: Database,
        registry: Registry,
        clients: Clients,
        http: httpx.AsyncClient,
        *,
        clock: Callable[[], float],
        hub: HubSettings,
        processes_dir: Path,
        runner: ProcessRunner | None = None,
        backoff: Backoff | None = None,
    ) -> None:
        self._plugins = {plugin.id: plugin for plugin in plugins}
        self._rows = ConnectionRows(database, clock)
        self._registry = registry
        self._runner = runner or NoProcesses()
        self._backoff = backoff or Backoff()
        # Connection id -> plugin id, of every stored connection.
        self._known: dict[str, str] = {}
        self._supervised: dict[str, Supervised] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._group: asyncio.TaskGroup | None = None
        # Changes to one connection must not interleave (stop, store, start).
        self._lock = asyncio.Lock()
        self._listeners: list[Callable[[str], None]] = []
        proxies = Proxies(registry)
        self._operations = Operations(plugins, registry, self, proxies)
        self._parts = HostParts(
            registry=registry,
            proxies=proxies,
            operations=self._operations,
            clients=clients,
            stores=Stores(database, clock),
            http=http,
            runner=self._runner,
            processes_dir=processes_dir,
            locale=hub.locale,
            public_url=hub.public_url,
        )
        types: dict[str, type[Entity[State]]] = {
            cls.type_id: cls for plugin in plugins for cls in plugin.types
        }
        self._persister = Persister(registry, LastStates(database), types)

    @property
    def operations(self) -> Operations:
        return self._operations

    def watch(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Call `listener(connection)` when a connection is added, changed or removed, or
        its status or guest overrides change. Returns the remover."""
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    @asynccontextmanager
    async def supervising(self) -> AsyncGenerator[None]:
        """Restore the last states, start every enabled connection and supervise them until
        the block exits; then stop every connection and save the states once more."""
        restored = await self._persister.restore()
        log.info("restored the last state of %d entities", restored)
        async with asyncio.TaskGroup() as group:
            self._group = group
            persisting = group.create_task(self._persister.run(), name="persister")
            try:
                await self._load()
                await self._sweep_processes()
                yield
            finally:
                async with self._lock:
                    await self._stop_all()
                self._group = None
                # After the connections: `stop()` may set values.
                persisting.cancel()

    def plugins(self) -> Mapping[str, str]:
        return dict(self._known)

    def running(self, connection: str) -> Connection[Settings] | None:
        supervised = self._supervised.get(connection)
        return None if supervised is None else supervised.running()

    async def list(self) -> list[ConnectionInfo]:
        """In the order they were added."""
        return [self._info(row) for row in (await self._rows.load()).values()]

    async def get(self, connection: str) -> ConnectionInfo:
        return self._info(await self._row(connection))

    async def health(self, connection: str) -> Health:
        supervised = self._supervised.get(connection)
        if supervised is not None:
            return await supervised.health()
        info = await self.get(connection)
        return Health(level="error", problem=info.problem or info.status)

    async def add(
        self,
        plugin: str,
        settings: Mapping[str, JsonValue],
        *,
        connection: str | None = None,
        enabled: bool = True,
    ) -> str:
        """Store a connection of `plugin` and start it. The id defaults to the plugin's,
        then `<plugin>_2`, `<plugin>_3`, … Returns the id."""
        async with self._lock:
            installed = self._plugins.get(plugin)
            if installed is None:
                raise InvalidArguments(f"plugin {plugin!r} is not installed")
            taken = (await self._rows.load()).keys()
            connection = connection or suggest_id(plugin, taken)
            check_id(connection, taken)
            stored = validated(installed, connection, settings)
            await self._rows.add(StoredConnection(connection, plugin, enabled, stored, {}))
            self._known[connection] = plugin
            if enabled:
                self._start(connection, installed, stored)
            self._changed(connection)
            return connection

    async def change(self, connection: str, settings: Mapping[str, JsonValue]) -> None:
        """Replace a connection's settings with a form's values and restart it. A secret the
        form leaves out keeps its stored value."""
        async with self._lock:
            row = await self._row(connection)
            plugin = self._plugins.get(row.plugin)
            if plugin is None:
                raise InvalidArguments(f"{connection}: plugin {row.plugin} is not installed")
            # Refused before the connection stops.
            validated(plugin, connection, keep_secrets(plugin, row.settings, settings))
            await self._stop(connection)
            try:
                # Read again: the connection may have saved settings until it stopped.
                current = await self._row(connection)
                merged = keep_secrets(plugin, current.settings, settings)
                await self._rows.save_settings(connection, validated(plugin, connection, merged))
            finally:
                await self._start_row(connection)
                self._changed(connection)

    async def set_enabled(self, connection: str, enabled: bool) -> None:
        async with self._lock:
            row = await self._row(connection)
            if row.enabled == enabled:
                return
            await self._rows.set_enabled(connection, enabled)
            if enabled:
                self._registry.enabled(connection)
                await self._start_row(connection)
            else:
                await self._stop(connection)
                self._registry.disabled(connection)
                await self._stop_processes(connection)
            self._changed(connection)

    async def set_guests(self, entity_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity (D10); None restores the plugin's. It
        applies at once, also to the connection's later runs."""
        connection, _, local_id = entity_id.partition(".")
        async with self._lock:
            row = await self._rows.get(connection)
            known = self._registry.record(entity_id) is not None
            # An override of an entity the plugin no longer creates can still be cleared.
            stale = row is not None and guests is None and local_id in row.guests
            if row is None or not (known or stale):
                raise NotFound(f"no entity {entity_id!r}")
            overrides = dict(row.guests)
            if guests is None:
                overrides.pop(local_id, None)
            else:
                overrides[local_id] = guests
            await self._rows.set_guests(connection, overrides)
            self._registry.override_guests(connection, overrides)
            self._changed(connection)

    async def remove(self, connection: str) -> None:
        """Stop a connection and forget it: its row, store, last states and entities."""
        async with self._lock:
            await self._row(connection)
            await self._stop(connection)
            await self._stop_processes(connection)
            # Before the row goes: a flush between would write its last states back.
            self._registry.forget(connection)
            await self._rows.remove(connection)
            del self._known[connection]
            self._changed(connection)

    async def _load(self) -> None:
        for row in (await self._rows.load()).values():
            self._known[row.id] = row.plugin
            self._registry.override_guests(row.id, row.guests)
            plugin = self._plugins.get(row.plugin)
            if plugin is None:
                log.warning("connection %s: plugin %s is not installed", row.id, row.plugin)
            if not row.enabled:
                self._registry.disabled(row.id)
            elif plugin is not None:
                self._start(row.id, plugin, row.settings)

    async def _sweep_processes(self) -> None:
        """Stop the processes of connections that are gone or off."""
        running = set(self._supervised)
        try:
            await stop_except(self._runner, lambda connection, _: connection in running)
        except Exception as err:
            log.warning("cannot check for leftover processes: %s", describe_error(err))

    async def _stop_processes(self, connection: str) -> None:
        # A restart leaves them running; switching the connection off does not.
        try:
            await stop_except(self._runner, lambda other, _: other != connection)
        except Exception as err:
            log.warning(
                "connection %s: stopping its processes failed: %s", connection, describe_error(err)
            )

    async def _row(self, connection: str) -> StoredConnection:
        row = await self._rows.get(connection)
        if row is None:
            raise NotFound(f"no connection {connection!r}")
        return row

    async def _start_row(self, connection: str) -> None:
        row = await self._row(connection)
        plugin = self._plugins.get(row.plugin)
        if row.enabled and plugin is not None:
            self._start(connection, plugin, row.settings)

    def _start(self, connection: str, plugin: Plugin, stored: Mapping[str, JsonValue]) -> None:
        if connection in self._supervised:
            raise RuntimeError(f"connection {connection!r} runs already")
        if self._group is None:
            raise RuntimeError("the supervisor is not running")
        supervised = Supervised(
            connection,
            plugin,
            stored,
            self._parts,
            backoff=self._backoff,
            store_settings=self._rows.save_settings,
            changed=self._changed,
        )
        self._supervised[connection] = supervised
        self._tasks[connection] = self._group.create_task(
            supervised.run(), name=f"supervise:{connection}"
        )

    async def _stop(self, connection: str) -> None:
        """Returns once it has stopped and no save of its settings is under way."""
        supervised = self._supervised.get(connection)
        if supervised is None:
            return
        task = self._tasks.pop(connection)
        task.cancel()
        await asyncio.wait([task])
        # An operation may still be saving from its caller's task; it finishes first. The
        # stopped host refuses later saves.
        await supervised.saved()
        del self._supervised[connection]
        self._changed(connection)

    async def _stop_all(self) -> None:
        async with asyncio.TaskGroup() as stopping:
            for connection in list(self._supervised):
                stopping.create_task(self._stop(connection), name=f"stop:{connection}")

    def _changed(self, connection: str) -> None:
        for listener in list(self._listeners):
            try:
                listener(connection)
            except Exception:
                log.exception("connection listener failed on %s", connection)

    def _info(self, row: StoredConnection) -> ConnectionInfo:
        status: RunStatus = "stopped"
        problem: str | None = None
        supervised = self._supervised.get(row.id)
        if row.plugin not in self._plugins:
            status, problem = "error", f"plugin {row.plugin} is not installed"
        elif supervised is not None:
            status, problem = supervised.status, supervised.problem
        return ConnectionInfo(
            row.id, row.plugin, row.enabled, status, problem, row.settings, row.guests
        )
