"""The engine seam: what encodes the feeds and serves their live pictures. Streams are named
by their source's entity id."""

from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from shelter_media import Feed


@dataclass(frozen=True, slots=True)
class EngineStatus:
    """What the engine says about one stream."""

    streaming: bool  # its feed runs: someone watches
    viewers: int = 0
    audio: bool | None = None  # None: not known while it does not run
    codec: str | None = None


@dataclass(frozen=True, slots=True)
class MjpegStream:
    """A `multipart/x-mixed-replace` body; the engine's feed runs while it is read. The
    reader calls `close` once, however the body ends."""

    chunks: AsyncIterator[bytes]
    content_type: str
    close: Callable[[], Awaitable[None]]


class Engine(Protocol):
    @property
    def problem(self) -> str | None:
        """Why nothing can stream, in plain words (e.g. a program is missing)."""
        ...

    async def sync(self, feeds: Mapping[str, Feed]) -> None:
        """Make the engine's streams exactly these."""
        ...

    async def status(self) -> Mapping[str, EngineStatus]: ...

    async def mjpeg(self, name: str) -> MjpegStream: ...

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        """One JPEG. `warm_up`: seconds to let a cold feed run first."""
        ...
