"""One socket's outgoing messages, coalesced so a slow client never falls behind (§5.4)."""

import asyncio
from collections.abc import Callable
from itertools import count

# What a newer message replaces: ("state", entity id), ("connection", connection id) or
# ("channel", "<channel>\0<key>"). A message that counts on its own has a key of its own.
type Key = tuple[str, str] | int


class Outbox:
    """Messages in the order they were put. A message put with a key replaces the unsent one
    of that key and goes last, so a slow client skips intermediate values, never the last.
    Messages that each count (results, events, channel messages without `latest`) are capped:
    past `limit` of them unsent, the rest are dropped and `full` is called once, for the
    session to close."""

    def __init__(self, *, limit: int, full: Callable[[], None]) -> None:
        self._limit = limit
        self._full = full
        self._queued: dict[Key, str] = {}
        self._counted = 0
        self._next = count()
        self._overflowed = False
        self._ready = asyncio.Event()

    def put(self, text: str) -> None:
        if self._counted == self._limit:
            if not self._overflowed:
                self._overflowed = True
                self._full()
            return
        self._counted += 1
        self._queued[next(self._next)] = text
        self._ready.set()

    def put_latest(self, key: tuple[str, str], text: str) -> None:
        # Last in order too: an older state must not follow a newer slice that holds its value.
        self._queued.pop(key, None)
        self._queued[key] = text
        self._ready.set()

    async def take(self) -> list[str]:
        """Everything queued, once there is something."""
        await self._ready.wait()
        self._ready.clear()
        taken = list(self._queued.values())
        self._queued.clear()
        self._counted = 0
        return taken
