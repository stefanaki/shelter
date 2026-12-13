import asyncio
import logging
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import replace

from pydantic import JsonValue
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    Plugin,
    Settings,
)

from shelter.db import ConnectionRows, StoredConnection
from shelter.registry import Persister, Registry
from shelter.supervisor.attempts import Attempts
from shelter.supervisor.backoff import Backoff
from shelter.supervisor.health import Health, connection_health, with_ui_problem
from shelter.supervisor.host import HostParts
from shelter.supervisor.listeners import ConnectionListeners
from shelter.supervisor.roster import Roster
from shelter.supervisor.rows import (
    ConnectionInfo,
    keep_secrets,
    listed,
    new_row,
    own_name,
    validated,
)
from shelter.supervisor.sweeps import delete_data, stop_processes, sweep_leftovers
from shelter.uis import PluginUis

log = logging.getLogger(__name__)

# A running connection's health is read again this often: its own check and its processes
# change it without telling.
HEALTH_EVERY = 30.0


class Supervisor:
    """A connection's life: its row, its attempts, its status and its health. It writes the
    `roster` that operations and routes read. `host` is what it gives every connection's
    host; `uis` are the plugins' UIs, since a broken one is in their connections' health."""

    def __init__(
        self,
        plugins: Sequence[Plugin],
        rows: ConnectionRows,
        registry: Registry,
        roster: Roster,
        host: HostParts,
        persister: Persister,
        uis: PluginUis,
        *,
        backoff: Backoff | None = None,
        health_every: float = HEALTH_EVERY,
    ) -> None:
        self._plugins = {plugin.id: plugin for plugin in plugins}
        self._rows = rows
        self._registry = registry
        self._roster = roster
        self._runner = host.runner
        self._in_flight = host.in_flight
        self._processes_data_dir = host.processes_data_dir
        self._persister = persister
        self._uis = uis
        # Changes to one connection must not interleave (stop, store, start).
        self._lock = asyncio.Lock()
        self._listeners = ConnectionListeners()
        self._health_every = health_every
        # The health each connection had when it was last read, since its last change.
        self._health: dict[str, Health] = {}
        self._attempts = Attempts(
            self._plugins,
            rows,
            roster,
            host,
            backoff=backoff or Backoff(),
            changed=self._changed,
            health_changed=self._recheck,
        )

    def watch(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Call `listener(connection)` when a connection is added, changed or removed, or
        its status, health or guest overrides change. Returns the remover."""
        return self._listeners.add(listener)

    @asynccontextmanager
    async def supervising(self) -> AsyncGenerator[None]:
        """Restore the last states, start every enabled connection and supervise them until
        the block exits; then stop every connection and save the states once more."""
        await asyncio.to_thread(self._uis.load)
        restored = await self._persister.restore()
        log.info("restored the last state of %d entities", restored)
        # Outermost: the calls into the connections live in it, and end before it does.
        async with self._in_flight.holding(), asyncio.TaskGroup() as group:
            self._attempts.group = group
            persisting = group.create_task(self._persister.run(), name="persister")
            checking = group.create_task(self._check_health(), name="health")
            try:
                await self._load()
                await sweep_leftovers(self._runner, self._supervised_ids())
                yield
            finally:
                checking.cancel()
                async with self._lock:
                    await self._attempts.stop_all()
                self._attempts.group = None
                # After the connections: `stop()` may set values.
                persisting.cancel()

    def installed(self) -> list[Plugin]:
        return list(self._plugins.values())

    def plugins(self) -> Mapping[str, str]:
        """The plugin id of every connection the hub knows, by connection id."""
        return self._roster.plugins()

    def running(self, connection: str) -> Connection[Settings] | None:
        """The connection's object while it runs."""
        return self._roster.running(connection)

    async def list(self) -> list[ConnectionInfo]:
        """In the order they were added."""
        return [self._info(row) for row in (await self._rows.load()).values()]

    async def get(self, connection: str) -> ConnectionInfo:
        return self._info(await self._row(connection))

    async def health(self, connection: str) -> Health:
        """A connection's health now. Its listeners hear when it differs from the one last
        read, so a health that changes on its own reaches them once anyone reads it."""
        supervised = self._roster.supervised(connection)
        if supervised is None:
            info = await self.get(connection)
            found = await connection_health(info.status, info.problem, None)
        else:
            found = await supervised.health()
        plugin = self._roster.plugin(connection)
        if plugin is None:
            raise NotFound(f"no connection {connection!r}")
        found = with_ui_problem(found, self._uis.problem(plugin))
        last = self._health.get(connection)
        self._health[connection] = found
        if last is not None and last != found:
            # Not `_changed`: the listeners read this health, which stays the last one read.
            self._listeners.changed(connection)
        return found

    async def add(
        self,
        plugin: str,
        settings: Mapping[str, JsonValue],
        *,
        connection: str | None = None,
        enabled: bool = True,
        name: str | None = None,
    ) -> str:
        """Store a connection of `plugin` and start it. The id defaults to the plugin's,
        then `<plugin>_2`, `<plugin>_3`, … `name` is the owner's, if any. Returns the id."""
        async with self._lock:
            self._check_running()
            installed = self._plugins.get(plugin)
            if installed is None:
                raise InvalidArguments(f"plugin {plugin!r} is not installed")
            taken = (await self._rows.load()).keys()
            row = new_row(
                installed, settings, taken, connection=connection, enabled=enabled, name=name
            )
            await self._rows.add(row)
            self._roster.add(row.id, plugin, self._info(row).name)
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
                await self._attempts.retry_others(row.plugin, connection)
            self._changed(connection)

    async def set_guests(self, entity_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity; None restores the plugin's. It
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

    async def rename(self, connection: str, name: str | None) -> None:
        """The owner's name for a connection; None (or blank) names it after its plugin and
        its id again. It applies at once and leaves the connection running."""
        async with self._lock:
            self._check_running()
            row = replace(await self._row(connection), name=own_name(name))
            await self._rows.set_name(connection, row.name)
            self._roster.rename(connection, self._info(row).name)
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
            plugin = self._roster.remove(connection)
            await self._attempts.retry_others(plugin, connection)
            self._changed(connection)

    async def _load(self) -> None:
        for row in (await self._rows.load()).values():
            self._roster.add(row.id, row.plugin, self._info(row).name)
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
        # Its listeners read its health anew.
        self._health.pop(connection, None)
        self._listeners.changed(connection)

    def _recheck(self, connection: str) -> None:
        """A job of the connection began to fail, or passed again."""
        if self._attempts.group is not None:
            self._attempts.group.create_task(
                self._read_health(connection), name=f"health:{connection}"
            )

    async def _check_health(self) -> None:
        while True:
            await asyncio.sleep(self._health_every)
            async with asyncio.TaskGroup() as reading:
                for connection in self._running_ids():
                    reading.create_task(self._read_health(connection))

    async def _read_health(self, connection: str) -> None:
        """Never raises: it runs in the supervisor's task group."""
        try:
            await self.health(connection)
        except NotFound:
            return  # removed meanwhile
        except Exception:
            log.exception("connection %s: reading its health failed", connection)

    def _info(self, row: StoredConnection) -> ConnectionInfo:
        return listed(row, self._plugins.get(row.plugin), self._roster.supervised(row.id))

    def _supervised_ids(self) -> set[str]:
        return {supervised.id for supervised in self._roster.every_supervised()}

    def _running_ids(self) -> Sequence[str]:
        return [s.id for s in self._roster.every_supervised() if s.status == "running"]
