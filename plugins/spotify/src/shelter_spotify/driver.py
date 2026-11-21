"""What the playback operations drive: a Soloist player over its socket (players.py) or
another Connect device through the Web API (web_players.py).

Rules the same for both, such as "toggle" and "previous restarts the track", are the
operations'; a driver only sends a command and waits until the player shows it.
"""

from dataclasses import dataclass
from typing import Literal, Protocol

from shelter_core.media import MediaItem, Repeat

LOCAL_ID = r"^[a-z][a-z0-9_]*$"
CAPABILITIES = ("play", "pause", "seek", "volume", "next_previous")
RESTART_AFTER = 3.0  # "previous" more than this far into a track restarts it
SEEK_SLACK_MS = 3000  # a seek shows when the position is this close

type Command = Literal["play", "pause", "stop", "next", "previous"]
# What players report as repeat, to the contract's values; anything else shows as None.
REPEATS: dict[str, Repeat] = {"off": "off", "context": "context", "track": "track"}


@dataclass(frozen=True, slots=True)
class Now:
    """What a player is doing, as the shared rules need it."""

    playing: bool
    uri: str | None  # the item's
    position: float  # seconds into it
    volume: int | None


class Driver(Protocol):
    name: str

    async def now(self) -> Now: ...

    async def play(self, native: str, context: str | None, track: str | None) -> None:
        """Play `native`: a track, a context, or (`context` and `track`) a context from one
        of its tracks. `track` is what should play then; None for a whole context."""
        ...

    async def control(self, command: Command, now: Now) -> None:
        """`now` is from `now()`, just before; "previous" always skips back."""
        ...

    async def seek(self, ms: float) -> None: ...

    async def volume(self, level: int) -> None: ...

    async def shuffle(self, on: bool) -> None: ...

    async def repeat(self, mode: Repeat) -> None: ...

    async def add_to_queue(self, uri: str) -> None: ...

    async def queue(self) -> tuple[MediaItem, ...]:
        """What plays next on it; nothing while it is not the account's active player."""
        ...

    async def activate(self) -> None: ...
