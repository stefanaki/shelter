import asyncio
import itertools
from collections.abc import Callable, Mapping

from pydantic import JsonValue
from shelter_core import NotFound, Plugin

from shelter.db import ConnectionRows
from shelter.supervisor.backoff import Backoff
from shelter.supervisor.host import HostParts
from shelter.supervisor.roster import Roster
from shelter.supervisor.supervised import Supervised


class Attempts:
    """Starts and stops each connection's `Supervised`, which the roster holds until its
    task has ended, also after a stop whose caller was cancelled. `group` is the
    supervisor's task group while it runs."""

    def __init__(
        self,
        plugins: Mapping[str, Plugin],
        rows: ConnectionRows,
        roster: Roster,
        parts: HostParts,
        *,
        backoff: Backoff,
        changed: Callable[[str], None],
        health_changed: Callable[[str], None],
    ) -> None:
        self._plugins = plugins
        self._rows = rows
        self._roster = roster
        self._parts = parts
        self._backoff = backoff
        self._changed = changed
        self._health_changed = health_changed
        self._starts = itertools.count()
        self.group: asyncio.TaskGroup | None = None

    def start(self, connection: str, plugin: Plugin, stored: Mapping[str, JsonValue]) -> None:
        assert self.group is not None
        supervised = Supervised(
            connection,
            plugin,
            stored,
            self._parts,
            backoff=self._backoff,
            store_settings=self._rows.save_settings,
            changed=self._changed,
            health_changed=self._health_changed,
            next_start=lambda: next(self._starts),
            group=self.group,
        )
        self._roster.supervise(supervised)
        supervised.task = self.group.create_task(supervised.run(), name=f"supervise:{connection}")

    async def restart(self, connection: str) -> None:
        """Stop it, and start it again from its row if it is enabled."""
        # A stop whose caller was cancelled may have left the ended attempt behind.
        await self.stop(connection)
        row = await self._rows.get(connection)
        if row is None:
            raise NotFound(f"no connection {connection!r}")
        plugin = self._plugins.get(row.plugin)
        if row.enabled and plugin is not None:
            self.start(connection, plugin, row.settings)

    async def retry_others(self, plugin: str, gone: str) -> None:
        """Restart at once the connections of `plugin` in `error`: one may have refused
        because `gone` ran, and its backoff may be minutes."""
        for connection, of in self._roster.plugins().items():
            supervised = self._roster.supervised(connection)
            if of == plugin and connection != gone and supervised and supervised.status == "error":
                await self.restart(connection)

    async def stop(self, connection: str) -> None:
        """Returns once it has stopped and no save of its settings is under way."""
        supervised = self._roster.supervised(connection)
        if supervised is None or supervised.task is None:
            return
        supervised.task.cancel()
        await asyncio.wait([supervised.task])
        # A save that an operation began goes on after the stop ended the operation; it
        # finishes first. The stopped host refuses later saves.
        await supervised.saved()
        if self._roster.release(supervised):
            self._changed(connection)

    async def stop_all(self) -> None:
        async with asyncio.TaskGroup() as stopping:
            for supervised in self._roster.every_supervised():
                stopping.create_task(self.stop(supervised.id), name=f"stop:{supervised.id}")
