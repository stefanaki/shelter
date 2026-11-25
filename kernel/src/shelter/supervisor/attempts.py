"""The supervised attempts of the enabled connections (§5.1): their start and stop, the order
in which they began to start, and the restart of one from its row."""

import asyncio
import itertools
from collections.abc import Callable, Iterable, Mapping

from pydantic import JsonValue
from shelter_core import NotFound, Plugin

from shelter.db import ConnectionRows
from shelter.supervisor.backoff import Backoff
from shelter.supervisor.host import HostParts
from shelter.supervisor.supervised import Supervised


class Attempts:
    """Each connection's `Supervised` until its task has ended, also after a stop whose
    caller was cancelled. `group` is the supervisor's task group while it runs."""

    def __init__(
        self,
        plugins: Mapping[str, Plugin],
        rows: ConnectionRows,
        parts: HostParts,
        *,
        backoff: Backoff,
        changed: Callable[[str], None],
    ) -> None:
        self._plugins = plugins
        self._rows = rows
        self._parts = parts
        self._backoff = backoff
        self._changed = changed
        self._supervised: dict[str, Supervised] = {}
        self._starts = itertools.count()
        self.group: asyncio.TaskGroup | None = None

    def get(self, connection: str) -> Supervised | None:
        return self._supervised.get(connection)

    def ids(self) -> set[str]:
        return set(self._supervised)

    def active(self, added: Iterable[str]) -> list[str]:
        """The connections that run, in the order of `added`, then those that are starting,
        in the order they began to start."""
        supervised = [self._supervised[c] for c in added if c in self._supervised]
        running = [s.id for s in supervised if s.status == "running"]
        starting = sorted((s for s in supervised if s.status == "starting"), key=lambda s: s.began)
        return running + [s.id for s in starting]

    def start(self, connection: str, plugin: Plugin, stored: Mapping[str, JsonValue]) -> None:
        assert connection not in self._supervised, f"{connection} runs already"
        assert self.group is not None
        supervised = Supervised(
            connection,
            plugin,
            stored,
            self._parts,
            backoff=self._backoff,
            store_settings=self._rows.save_settings,
            changed=self._changed,
            next_start=lambda: next(self._starts),
        )
        self._supervised[connection] = supervised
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

    async def retry_others(self, plugins: Mapping[str, str], plugin: str, gone: str) -> None:
        """Restart at once the connections of `plugin` in `error` (`plugins`: the plugin of
        each connection): one may have refused because `gone` ran (§5.1), and its backoff
        may be minutes."""
        for connection, of in list(plugins.items()):
            supervised = self._supervised.get(connection)
            if of == plugin and connection != gone and supervised and supervised.status == "error":
                await self.restart(connection)

    async def stop(self, connection: str) -> None:
        """Returns once it has stopped and no save of its settings is under way."""
        supervised = self._supervised.get(connection)
        if supervised is None or supervised.task is None:
            return
        supervised.task.cancel()
        await asyncio.wait([supervised.task])
        # An operation may still be saving from its caller's task; it finishes first. The
        # stopped host refuses later saves.
        await supervised.saved()
        if self._supervised.get(connection) is supervised:
            del self._supervised[connection]
            self._changed(connection)

    async def stop_all(self) -> None:
        async with asyncio.TaskGroup() as stopping:
            for connection in list(self._supervised):
                stopping.create_task(self.stop(connection), name=f"stop:{connection}")
