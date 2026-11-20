"""The supervisor's records: one connection across its attempts, and its status."""

import asyncio
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import Plugin, Settings

from shelter.scope import Scope
from shelter.wire import RunStatus


@dataclass(frozen=True, slots=True)
class ConnectionStatus:
    id: str
    plugin: str
    status: RunStatus
    # Why it is in `error`.
    problem: str | None = None


class Supervised:
    """One connection the supervisor runs, across its attempts."""

    def __init__(
        self, connection: str, plugin: Plugin, stored: dict[str, JsonValue], guests: dict[str, bool]
    ) -> None:
        self.id = connection
        self.plugin = plugin
        self.stored = stored
        self.guests = guests
        self.status: RunStatus = "stopped"
        # Its first start is over, or it never began; the stream registry waits for this.
        self.settled = False
        self.problem: str | None = None
        # Validated from `stored` when supervision begins; `save_settings` replaces it.
        self.settings: Settings | None = None
        self.scope: Scope | None = None
        # The last scope that published: its entities stay in view while it restarts.
        self.shown: Scope | None = None
        self.task: asyncio.Task[None] | None = None
        # Two saves at once would each start from the same settings.
        self.saving = asyncio.Lock()
