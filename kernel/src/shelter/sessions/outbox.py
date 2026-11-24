"""One socket's outgoing messages, coalesced so a slow client never falls behind (§5.4)."""

import asyncio
from collections import deque

# What a newer message replaces: ("state", entity id), ("connection", connection id) or
# ("channel", "<channel>\0<key>").
type Key = tuple[str, str]


class Outbox:
    """A FIFO for messages that each count (results), and the latest message per key for
    those that replace each other. A slow client skips intermediate values, never the last."""

    def __init__(self) -> None:
        self._fifo = deque[str]()
        self._latest: dict[Key, str] = {}
        self._ready = asyncio.Event()

    def put(self, text: str) -> None:
        self._fifo.append(text)
        self._ready.set()

    def put_latest(self, key: Key, text: str) -> None:
        # Last in order too: an older state must not follow a newer slice that holds its value.
        self._latest.pop(key, None)
        self._latest[key] = text
        self._ready.set()

    async def take(self) -> list[str]:
        """Everything queued, once there is something: the FIFO first, then the latest."""
        await self._ready.wait()
        self._ready.clear()
        taken = [*self._fifo, *self._latest.values()]
        self._fifo.clear()
        self._latest.clear()
        return taken
