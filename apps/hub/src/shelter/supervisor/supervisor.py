"""The supervisor (§5.1): stored connections to running ones. The owner adds, changes,
disables and removes connections here; each change reaches the running hub at once."""

import asyncio
import logging
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from pydantic import JsonValue
from shelter_core import (
    Clients,
    Connection,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    Plugin,
    Settings,
)

from shelter.channels import Channels
from shelter.config import HubSettings
from shelter.db import ConnectionRows, Database, StoredConnection
from shelter.operations import Operations
from shelter.processes import NoProcesses, ProcessRunner
from shelter.registry import Registry
from shelter.routes import Routes
from shelter.supervisor.assembly import assemble
from shelter.supervisor.attempts import Attempts
from shelter.supervisor.backoff import Backoff
from shelter.supervisor.health import Health, connection_health, with_ui_problem
from shelter.supervisor.listeners import ConnectionListeners
from shelter.supervisor.rows import (
    ConnectionInfo,
    keep_secrets,
    listed,
    new_row,
    validated,
)
from shelter.supervisor.sweeps import delete_data, stop_processes, sweep_leftovers
from shelter.uis import PluginUis, UiLocator, find_ui

log = logging.getLogger(__name__)


class Supervisor:
    """It implements `shelter.operations.Connections`, so it builds the operations, and the
    proxies they share with every connection's hub door, and the connections' routes. It
    reads the plugins' UIs, since a broken one is in their connections' health."""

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
        processes_data_dir: Path,
        runner: ProcessRunner | None = None,
        backoff: Backoff | None = None,
        locate_ui: UiLocator = find_ui,
    ) -> None:
        self._plugins = {plugin.id: plugin for plugin in plugins}
        self._rows = ConnectionRows(database, clock)
        self._registry = registry
        self._runner = runner or NoProcesses()
        self._processes_data_dir = processes_data_dir
        # Connection id -> plugin id, of every stored connection.
        self._known: dict[str, str] = {}
        # Changes to one connection must not interleave (stop, store, start).
        self._lock = asyncio.Lock()
        self._listeners = ConnectionListeners()
        self._built = assemble(
            plugins,
            self,
            database,
            registry,
            clients,
            http,
            clock=clock,
            hub=hub,
            processes_dir=processes_dir,
            processes_data_dir=processes_data_dir,
            runner=self._runner,
            locate_ui=locate_ui,
        )
        self._attempts = Attempts(
            self._plugins,
            self._rows,
            self._built.host,
            backoff=backoff or Backoff(),
            changed=self._changed,
        )

    @property
    def operations(self) -> Operations:
        return self._built.operations

    @property
    def routes(self) -> Routes:
        return self._built.routes

    @property
    def uis(self) -> PluginUis:
        return self._built.uis

    @property
    def channels(self) -> Channels:
        return self._built.channels

    def watch(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Call `listener(connection)` when a connection is added, changed or removed, or
        its status or guest overrides change. Returns the remover."""
        return self._listeners.add(listener)

    @asynccontextmanager
    async def supervising(self) -> AsyncGenerator[None]:
        """Restore the last states, start every enabled connection and supervise them until
        the block exits; then stop every connection and save the states once more."""
        await asyncio.to_thread(self._built.uis.load)
        restored = await self._built.persister.restore()
        log.info("restored the last state of %d entities", restored)
        async with asyncio.TaskGroup() as group:
            self._attempts.group = group
            persisting = group.create_task(self._built.persister.run(), name="persister")
            try:
                await self._load()
                await sweep_leftovers(self._runner, self._attempts.ids())
                yield
            finally:
                async with self._lock:
                    await self._attempts.stop_all()
                self._attempts.group = None
                # After the connections: `stop()` may set values.
                persisting.cancel()

    def installed(self) -> list[Plugin]:
        return list(self._plugins.values())

    def plugins(self) -> Mapping[str, str]:
        return dict(self._known)

    def active(self) -> list[str]:
        """The connections that run, in the order they were added, then those that are
        starting, in the order they began to start."""
        return self._attempts.active(self._known)

    def running(self, connection: str) -> Connection[Settings] | None:
        supervised = self._attempts.get(connection)
        return None if supervised is None else supervised.running()

    async def list(self) -> list[ConnectionInfo]:
        """In the order they were added."""
        return [self._info(row) for row in (await self._rows.load()).values()]

    async def get(self, connection: str) -> ConnectionInfo:
        return self._info(await self._row(connection))

    async def health(self, connection: str) -> Health:
        supervised = self._attempts.get(connection)
        if supervised is None:
            info = await self.get(connection)
            found = await connection_health(info.status, info.problem, None)
        else:
            found = await supervised.health()
        return with_ui_problem(found, self._built.uis.problem(self._known[connection]))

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
            self._check_running()
            installed = self._plugins.get(plugin)
            if installed is None:
                raise InvalidArguments(f"plugin {plugin!r} is not installed")
            taken = (await self._rows.load()).keys()
            row = new_row(installed, settings, taken, connection=connection, enabled=enabled)
            await self._rows.add(row)
            self._known[row.id] = plugin
            if enabled:
                self._attempts.start(row.id, installed, row.settings)
            self._changed(row.id)
            return row.id

    async def change(self, connection: str, settings: Mapping[str, JsonValue]) -> None:
        """Replace a connection's settings with a form's values and restart it. A secret the
        form leaves out keeps its stored value."""
        async with self._lock:
            self._check_running()
            row = await self._row(connection)
            plugin = self._plugins.get(row.plugin)
            if plugin is None:
                raise InvalidArguments(f"{connection}: plugin {row.plugin} is not installed")
            # Refused before the connection stops.
            validated(plugin, connection, keep_secrets(plugin, row.settings, settings))
            await self._attempts.stop(connection)
            try:
                # Read again: the connection may have saved settings until it stopped.
                current = await self._row(connection)
                merged = keep_secrets(plugin, current.settings, settings)
                await self._rows.save_settings(connection, validated(plugin, connection, merged))
            finally:
                await self._attempts.restart(connection)
                self._changed(connection)

    async def set_enabled(self, connection: str, enabled: bool) -> None:
        async with self._lock:
            self._check_running()
            row = await self._row(connection)
            if row.enabled == enabled:
                return
            await self._rows.set_enabled(connection, enabled)
            if enabled:
                self._registry.enabled(connection)
                await self._attempts.restart(connection)
            else:
                await self._attempts.stop(connection)
                self._registry.disabled(connection)
                await stop_processes(self._runner, connection)
                await self._attempts.retry_others(self._known, row.plugin, connection)
            self._changed(connection)

    async def set_guests(self, entity_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity (D10); None restores the plugin's. It
        applies at once, also to the connection's later runs."""
        connection, _, local_id = entity_id.partition(".")
        async with self._lock:
            self._check_running()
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
        """Stop a connection and forget it: its row, store, states, entities and process data."""
        async with self._lock:
            self._check_running()
            await self._row(connection)
            await self._attempts.stop(connection)
            await stop_processes(self._runner, connection)
            # Before the row goes: a flush between would write its last states back.
            self._registry.forget(connection)
            await self._rows.remove(connection)
            await delete_data(connection, self._processes_data_dir / connection)
            plugin = self._known.pop(connection)
            await self._attempts.retry_others(self._known, plugin, connection)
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
                self._attempts.start(row.id, plugin, row.settings)

    async def _row(self, connection: str) -> StoredConnection:
        row = await self._rows.get(connection)
        if row is None:
            raise NotFound(f"no connection {connection!r}")
        return row

    def _check_running(self) -> None:
        if self._attempts.group is None:
            raise ConnectionUnavailable("the supervisor is not running")

    def _changed(self, connection: str) -> None:
        self._listeners.changed(connection)

    def _info(self, row: StoredConnection) -> ConnectionInfo:
        return listed(row, row.plugin in self._plugins, self._attempts.get(row.id))
