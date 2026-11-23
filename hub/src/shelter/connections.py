"""Connections: the stored rows, and the supervisor kept in step with them."""

import asyncio
import logging
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field

from pydantic import JsonValue, ValidationError
from shelter_core import InvalidArguments, NotFound, Plugin, describe_error

from shelter.db import ConnectionRows, StoredConnection
from shelter.discovery import contract_operations
from shelter.operations import Operations
from shelter.processes import NoProcesses, ProcessRunner, stop_except
from shelter.state import State
from shelter.supervisor import Supervisor
from shelter.validation import explain, issues
from shelter.wire import RunStatus

log = logging.getLogger(__name__)

_ID = re.compile(r"^[a-z][a-z0-9_]*$")
# The `connections.id` column; entity ids add a local id to it.
_ID_LENGTH = 64

# Names the hub uses for itself; contract namespaces of installed plugins are added.
HUB_NAMESPACES = frozenset(
    {"hub", "agent", "media", "tv", "audio", "screen", "streams", "automation", "notify", "oauth"}
)


@dataclass(frozen=True, slots=True)
class ConnectionInfo:
    id: str
    plugin: str
    enabled: bool
    # Shipped with the hub: settings from config.toml, not editable.
    single: bool
    status: RunStatus
    problem: str | None = None
    # As stored, secrets in clear; for the owner's view, which hides them.
    settings: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue], repr=False)
    # Local entity id -> the owner's guest visibility override.
    guests: Mapping[str, bool] = field(default_factory=dict[str, bool])


class Connections:
    """Owners change connections here; each change reaches the supervisor at once, without a
    hub restart. `config` holds config.toml's plugin tables, the single plugins' settings."""

    def __init__(
        self,
        *,
        plugins: Sequence[Plugin],
        rows: ConnectionRows,
        supervisor: Supervisor,
        operations: Operations,
        state: State,
        config: Mapping[str, Mapping[str, JsonValue]],
        processes: ProcessRunner | None = None,
    ) -> None:
        self._processes = processes or NoProcesses()
        self._plugins = {p.id: p for p in plugins}
        self._singles = {p.id: p for p in plugins if p.single}
        self._rows = rows
        self._supervisor = supervisor
        self._operations = operations
        self._state = state
        self._config = config
        contracts = {op.partition(".")[0] for op in contract_operations(plugins)}
        self._reserved = HUB_NAMESPACES | contracts
        # Changes to one connection must not interleave (stop, store, start).
        self._lock = asyncio.Lock()
        self._listeners: list[Callable[[str], None]] = []

    def on_change(self, listener: Callable[[str], None]) -> None:
        """Call `listener(connection)` when a connection is added, changed or removed, or
        its status or entities change."""
        self._listeners.append(listener)
        self._supervisor.on_change(listener)

    async def load(self) -> None:
        """Supervise every enabled row and every single plugin. Once, before `Supervisor.run`."""
        for plugin in self._plugins.values():
            self._operations.add_plugin(plugin)
        for row in (await self._rows.load()).values():
            plugin = self._plugins.get(row.plugin)
            single = row.id if row.id in self._singles else row.plugin
            if single in self._singles:
                log.warning("connection %s: clashes with single plugin %s; ignored", row.id, single)
                continue
            self._operations.add_connection(row.id, row.plugin)
            if plugin is None:
                log.warning("connection %s: plugin %s is not installed", row.id, row.plugin)
            elif row.enabled:
                self._supervisor.start(row.id, plugin, row.settings, row.guests)
        for plugin in self._singles.values():
            self._operations.add_connection(plugin.id, plugin.id)
            self._supervisor.start(plugin.id, plugin, self._config.get(plugin.id, {}), {})
        for table in self._config.keys() - self._singles.keys():
            log.warning("config.toml [%s]: no single plugin %r is installed", table, table)

    async def list(self) -> list[ConnectionInfo]:
        """Stored connections in the order they were added, then the single plugins."""
        rows = await self._rows.load()
        stored = [self._info(row) for row in rows.values() if row.id not in self._singles]
        return stored + [self._single_info(p) for p in self._singles.values()]

    async def get(self, connection: str) -> ConnectionInfo:
        if (single := self._singles.get(connection)) is not None:
            return self._single_info(single)
        return self._info(await self._row(connection))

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
            if installed.single:
                raise InvalidArguments(f"plugin {plugin!r} is built into the hub")
            rows = await self._rows.load()
            connection = connection or self._suggest(plugin, rows)
            self._check_id(connection, rows)
            stored = _validated(installed, connection, settings)
            row = StoredConnection(connection, plugin, enabled, stored, {})
            await self._rows.add(row)
            self._operations.add_connection(connection, plugin)
            if enabled:
                self._supervisor.start(connection, installed, stored, {})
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
            _validated(plugin, connection, keep_secrets(plugin, row.settings, settings))
            await self._supervisor.stop(connection)
            try:
                # Read again: the connection may have saved settings until it stopped.
                current = await self._row(connection)
                merged = keep_secrets(plugin, current.settings, settings)
                await self._rows.save_settings(connection, _validated(plugin, connection, merged))
            finally:
                await self._start(connection)
                self._changed(connection)

    async def set_enabled(self, connection: str, enabled: bool) -> None:
        async with self._lock:
            row = await self._row(connection)
            if row.enabled == enabled:
                return
            await self._rows.set_enabled(connection, enabled)
            if enabled:
                await self._start(connection)
            else:
                await self._supervisor.stop(connection)
                await self._stop_processes(connection)
            self._changed(connection)

    async def set_guests(self, entity_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity (D10); None restores the plugin's.
        It applies at once, also to the connection's later runs."""
        connection, _, local_id = entity_id.partition(".")
        if connection in self._singles:
            raise InvalidArguments(f"{connection} is built into the hub; its entities keep theirs")
        async with self._lock:
            row = await self._rows.get(connection)
            shown = {e.id for e in self._supervisor.entities(connection)}
            # An override of an entity the plugin no longer creates can still be cleared.
            stale = row is not None and guests is None and local_id in row.guests
            if row is None or (entity_id not in shown and not stale):
                raise NotFound(f"no entity {entity_id!r}")
            overrides = dict(row.guests)
            if guests is None:
                overrides.pop(local_id, None)
            else:
                overrides[local_id] = guests
            await self._rows.set_guests(connection, overrides)
            self._supervisor.override_guests(connection, local_id, guests)

    async def remove(self, connection: str) -> None:
        """Stop a connection and forget it: its row, storage, last states and entities."""
        async with self._lock:
            await self._row(connection)
            await self._supervisor.stop(connection)
            await self._stop_processes(connection)
            # Before the rows go: a flush meanwhile would write its last states back.
            self._state.forget_connection(connection)
            await self._rows.remove(connection)
            self._operations.remove_connection(connection)
            self._changed(connection)

    async def sweep_processes(self) -> None:
        """Stop the processes of connections that are gone or off. Once, after `load`."""
        running = set(self._supervisor.connections())
        try:
            await stop_except(self._processes, lambda connection, _: connection in running)
        except Exception as err:
            log.warning("cannot check for leftover processes: %s", describe_error(err))

    async def _stop_processes(self, connection: str) -> None:
        # Stopping a connection to restart it leaves them running; switching it off does not.
        try:
            await stop_except(self._processes, lambda c, _: c != connection)
        except Exception as err:
            log.warning(
                "connection %s: stopping its processes failed: %s", connection, describe_error(err)
            )

    async def _row(self, connection: str) -> StoredConnection:
        if connection in self._singles:
            raise InvalidArguments(f"{connection} is built into the hub; edit config.toml")
        row = await self._rows.get(connection)
        if row is None:
            raise NotFound(f"no connection {connection!r}")
        return row

    async def _start(self, connection: str) -> None:
        row = await self._row(connection)
        plugin = self._plugins.get(row.plugin)
        if row.enabled and plugin is not None and not plugin.single:
            self._supervisor.start(connection, plugin, row.settings, row.guests)

    def _changed(self, connection: str) -> None:
        for listener in list(self._listeners):
            try:
                listener(connection)
            except Exception:
                log.exception("connection listener failed on %s", connection)

    def _info(self, row: StoredConnection) -> ConnectionInfo:
        plugin = self._plugins.get(row.plugin)
        status: RunStatus = "stopped"
        problem: str | None = None
        if plugin is None or plugin.single:
            status = "error"
            problem = f"plugin {row.plugin} is " + ("built in" if plugin else "not installed")
        elif row.enabled:
            try:
                running = self._supervisor.status(row.id)
                status, problem = running.status, running.problem
            except NotFound:
                pass  # A change is between storing the row and starting it.
        return ConnectionInfo(
            row.id, row.plugin, row.enabled, False, status, problem, row.settings, row.guests
        )

    def _single_info(self, plugin: Plugin) -> ConnectionInfo:
        status = self._supervisor.status(plugin.id)
        settings = dict(self._config.get(plugin.id, {}))
        return ConnectionInfo(
            plugin.id, plugin.id, True, True, status.status, status.problem, settings
        )

    def _check_id(self, connection: str, rows: Mapping[str, StoredConnection]) -> None:
        if not _ID.match(connection) or len(connection) > _ID_LENGTH:
            raise InvalidArguments(
                f"{connection!r}: use up to {_ID_LENGTH} lowercase letters, digits and _, "
                "starting with a letter"
            )
        if connection in rows or connection in self._singles:
            raise InvalidArguments(f"connection id {connection!r} is taken")
        if connection in self._reserved:
            raise InvalidArguments(f"{connection!r} is a name the hub uses; pick another")

    def _suggest(self, plugin: str, rows: Mapping[str, StoredConnection]) -> str:
        taken = rows.keys() | self._singles.keys() | self._reserved
        if plugin not in taken:
            return plugin
        n = 2
        while f"{plugin}_{n}" in taken:
            n += 1
        return f"{plugin}_{n}"


def _validated(
    plugin: Plugin, connection: str, settings: Mapping[str, JsonValue]
) -> dict[str, JsonValue]:
    """The settings as stored, or `InvalidArguments` saying what is wrong."""
    try:
        return plugin.settings.model_validate(dict(settings)).stored()
    except Exception as err:
        problem = explain(err, "settings")
        found = issues(err) if isinstance(err, ValidationError) else ()
        raise InvalidArguments(f"{connection}: invalid settings: {problem}", found) from None


def keep_secrets(
    plugin: Plugin, stored: Mapping[str, JsonValue], given: Mapping[str, JsonValue]
) -> dict[str, JsonValue]:
    """`given` with the stored secrets it leaves out: a client never gets secrets back, so a
    form leaves them out to keep them."""
    fields = plugin.settings.model_fields
    keys = {fields[name].alias or name for name in plugin.settings.secret_fields()}
    return {**{k: stored[k] for k in keys - given.keys() if k in stored}, **given}
