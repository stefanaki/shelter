"""Watching a live stream (the `live` routes and `media.webrtc`): each viewer's source is
checked and its feed put in the engine, then the engine's answer is bounded, and a failure
is the stream's error."""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable

from shelter_core import (
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationFailed,
    OperationTimeout,
    ShelterError,
    State,
    describe_error,
)
from shelter_media import Feed, StreamSource

from shelter_media_plugin.engine import Engine, LiveBody
from shelter_media_plugin.live import OFF, OWN_PICTURE, LiveFeeds
from shelter_media_plugin.watched import Watched

OPEN_TIMEOUT = 20.0  # an answer, the first bytes or a picture from a cold feed
WARM_UP = 1.0  # a cold camera runs this long before a snapshot


class Viewers:
    """The engine's live pictures for viewers, through the feeds of `feeds`."""

    def __init__(self, feeds: LiveFeeds, engine: Engine, log: logging.Logger) -> None:
        self._feeds = feeds
        self._engine = engine
        self._log = log

    async def _open(self, source: StreamSource[State]) -> Watched:
        """The source's feed, in the engine, if it may be watched now."""
        if not self._feeds.is_live(source.id):
            raise NotFound(f"{source.id} has no live stream")
        # Before the first sync, a viewer's feed would hand the engine part of the list; and
        # the feed is read after it, so it is no older than the one the sync asked for.
        await self._until_first_sync()
        stream = await source.stream(OWN_PICTURE)
        if not isinstance(stream, Feed):
            raise NotFound(f"{source.id} has no live stream")
        return await self._feeds.take(source.id, stream)

    async def _open_picture(self, source: StreamSource[State]) -> Watched:
        """As `_open`, for a viewer that wants a picture, which a sound feed does not have."""
        watched = await self._open(source)
        if not watched.feed.has_picture:
            raise InvalidArguments(f"{source.id} has sound and no picture")
        return watched

    async def _until_first_sync(self) -> None:
        """Wait for the first sync, or raise `OFF` if the connection stops first."""
        async with asyncio.TaskGroup() as tasks:
            synced = tasks.create_task(self._feeds.first_sync.wait())
            stopped = tasks.create_task(self._feeds.stopped.wait())
            await asyncio.wait([synced, stopped], return_when=asyncio.FIRST_COMPLETED)
            synced.cancel()
            stopped.cancel()
        if not self._feeds.first_sync.is_set():
            raise ConnectionUnavailable(OFF)

    async def webrtc(self, source: StreamSource[State], offer: str) -> str:
        watched = await self._open(source)
        return await self._guard(source.id, watched, self._engine.webrtc(source.id, offer))

    async def mse(self, source: StreamSource[State], codecs: str) -> LiveBody:
        watched = await self._open(source)
        body = await self._guard(source.id, watched, self._engine.mse(source.id, codecs))
        chunks = self._until_failure(source.id, watched, body.chunks)
        return LiveBody(chunks, body.content_type, body.close)

    async def mjpeg(self, source: StreamSource[State]) -> LiveBody:
        watched = await self._open_picture(source)
        return await self._guard(source.id, watched, self._engine.mjpeg(source.id))

    async def snapshot(self, source: StreamSource[State]) -> bytes:
        watched = await self._open_picture(source)
        warm_up = 0.0 if watched.status.streaming else WARM_UP
        work = self._engine.snapshot(source.id, warm_up)
        return await self._guard(source.id, watched, work, warm_up)

    async def _guard[T](
        self, source_id: str, watched: Watched, work: Awaitable[T], extra: float = 0.0
    ) -> T:
        """An engine call, bounded; its failure is the stream's error until it streams."""
        try:
            async with asyncio.timeout(OPEN_TIMEOUT + extra):
                return await work
        except Exception as err:
            # An engine that cannot do it says so with `OperationFailed`; other refusals
            # (e.g. `NotFound`) are not the stream's fault.
            if isinstance(err, ShelterError) and not isinstance(err, OperationFailed):
                raise
            message = "the engine did not answer" if isinstance(err, TimeoutError) else None
            watched.failed = message or describe_error(err)
            await self._feeds.tell(source_id, watched)
            self._log.warning("stream %s: %s", source_id, watched.failed)
            failure = OperationTimeout if isinstance(err, TimeoutError) else OperationFailed
            raise failure(f"{source_id}: {watched.failed}") from err

    async def _until_failure(
        self, source_id: str, watched: Watched, chunks: AsyncIterator[bytes]
    ) -> AsyncIterator[bytes]:
        """`chunks` until they end or fail. A GET body cannot say why it broke off, so a
        failure ends it and is the stream's error, which the viewer reads in the source's
        state."""
        try:
            async for chunk in chunks:
                yield chunk
        except Exception as err:
            watched.failed = describe_error(err)
            self._log.warning("stream %s broke off: %s", source_id, watched.failed)
            await self._feeds.tell(source_id, watched)
