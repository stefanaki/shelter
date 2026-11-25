"""Live pictures (§7.2): every stream source's feed, the engine's streams, who watches, and
what each source is told of it.

A source's feed is what its `stream` gives for its own picture. The media plugin asks each
stream source that is no library when it comes, and again when a viewer asks for it, so a
source that cannot be watched now refuses the viewer with its own error.
"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Awaitable, Mapping

from shelter_core import (
    Change,
    ConnectionUnavailable,
    EntityAdded,
    EntityRemoved,
    Hub,
    NotFound,
    OperationFailed,
    OperationTimeout,
    ShelterError,
    State,
    describe_error,
)
from shelter_media import Feed, Library, PlayerProfile, StreamRequest, StreamSource

from shelter_media_plugin.engine import Engine, EngineStatus, LiveBody
from shelter_media_plugin.watched import Watched

OFF = "live pictures are off: the media connection is not running"
SYNC_TIMEOUT = 60.0  # the engine may restart its process
STATUS_TIMEOUT = 5.0
OPEN_TIMEOUT = 20.0  # an answer, the first bytes or a picture from a cold feed
RETRY_SYNC = 5.0
DEBOUNCE = 1.0  # quiet before the engine's list is rewritten
POLL_EVERY = 2.0  # status reads while something streams
KICK_FOR = 15.0  # after a request to watch, poll this long anyway
SETTLE_WAIT = 20.0  # the first sync waits this long at most for the sources to come
WARM_UP = 1.0  # a cold camera runs this long before a snapshot

# What the engine takes in: a feed is raw, so the profile only names the engine.
ENGINE_PROFILE = PlayerProfile(
    name="go2rtc", containers=("rtsp",), video_codecs=("h264",), audio_codecs=("opus",)
)
OWN_PICTURE = StreamRequest(profile=ENGINE_PROFILE)
# The proxies' type: an interface is generic in its state model, and a proxy's is any of it.
STREAM_SOURCE: type[StreamSource[State]] = StreamSource


class LiveFeeds:
    """The feeds of every stream source, kept in the engine, and their status in the
    sources."""

    def __init__(self, hub: Hub, engine: Engine, log: logging.Logger) -> None:
        self._hub = hub
        self._engine = engine
        self._log = log
        self._feeds: dict[str, Watched] = {}
        self._synced: dict[str, Feed] | None = None  # None: the engine never had a list
        self._sync_lock = asyncio.Lock()
        self._asking: set[str] = set()  # sources to ask for their feed
        self._changed = asyncio.Event()  # a feed may have changed: the engine needs a sync
        self._listed = asyncio.Event()  # a stream source came, went or changed its status
        # The first sync after the start has run: a viewer may change the list from now on.
        self._first_sync = asyncio.Event()
        self._stopped = asyncio.Event()  # `serve` has ended: no sync is coming
        self._kick = asyncio.Event()  # someone asked to watch: poll now
        self._kicked_until = 0.0

    def watch(self) -> None:
        self._hub.watch(self._on_change, type=STREAM_SOURCE)

    async def serve(self) -> None:
        """Keep the engine's streams in line with the feeds, and the sources' status in line
        with what it says, until cancelled."""
        self._asking.update(self._live_sources())
        self._changed.set()
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self._sync_loop())
                tasks.create_task(self._poll_loop())
        finally:
            self._stopped.set()

    async def off(self) -> None:
        """Tell every source that nothing streams it now."""
        for source_id, watched in list(self._feeds.items()):
            watched.status = EngineStatus(False)
            watched.failed = OFF
            await self._tell(source_id, watched)

    # -- the feeds --

    def _live_sources(self) -> list[str]:
        """Stream sources with a picture of their own: a library has none."""
        return [
            info.id
            for info in self._hub.entities(STREAM_SOURCE)
            if Library.type_id not in info.types
        ]

    def _on_change(self, change: Change) -> None:
        if isinstance(change, EntityAdded) and change.entity in self._live_sources():
            self._asking.add(change.entity)
            self._changed.set()
        elif isinstance(change, EntityRemoved):
            self._asking.discard(change.entity)
            if self._feeds.pop(change.entity, None):
                self._changed.set()
        self._listed.set()

    def _restored(self) -> bool:
        """A stream source is listed whose connection has not started yet."""
        for source_id in self._live_sources():
            state = self._hub.state(source_id)
            if state is not None and state.status == "restored":
                return True
        return False

    async def _ask(self, source_id: str) -> Feed | None:
        try:
            stream = await self._source(source_id).stream(OWN_PICTURE)
        except ShelterError as err:
            self._log.debug("%s gives no feed now: %s", source_id, describe_error(err))
            return None
        return stream if isinstance(stream, Feed) else None

    def _learn(self, source_id: str, feed: Feed) -> None:
        watched = self._feeds.get(source_id)
        if watched is None:
            self._feeds[source_id] = Watched(feed)
        else:
            watched.feed = feed

    def _source(self, source_id: str) -> StreamSource[State]:
        return self._hub.get(STREAM_SOURCE, source_id)

    # -- the engine --

    async def _sync_loop(self) -> None:
        # A start must not hand the engine half the list: it may restart on every change.
        with contextlib.suppress(TimeoutError):
            async with asyncio.timeout(SETTLE_WAIT):
                while self._restored():
                    self._listed.clear()
                    await self._listed.wait()
        while True:
            await self._changed.wait()
            # Several connections add their sources one after another: wait until they are
            # done.
            while True:
                self._changed.clear()
                await asyncio.sleep(DEBOUNCE)
                if not self._changed.is_set():
                    break
            while self._asking:
                source_id = self._asking.pop()
                feed = await self._ask(source_id)
                # It may have gone while it was asked.
                if feed is not None and source_id in self._live_sources():
                    self._learn(source_id, feed)
            try:
                await self._sync()
            except Exception as err:
                self._log.warning("updating the engine's streams failed: %s", describe_error(err))
                self._first_sync.set()
                self._changed.set()
                await self._tell_all()
                await asyncio.sleep(RETRY_SYNC)
                continue
            self._first_sync.set()
            await self._tell_all()

    async def _sync(self) -> None:
        async with self._sync_lock:
            feeds = {source_id: watched.feed for source_id, watched in self._feeds.items()}
            # The engine starts with the first feed.
            if feeds == self._synced or (not feeds and self._synced is None):
                return
            async with asyncio.timeout(SYNC_TIMEOUT):
                await self._engine.sync(feeds)
            if self._engine.problem is None:
                self._synced = feeds
                # A restarted source's viewers may still watch: read the status again.
                self._wake()

    async def _poll_loop(self) -> None:
        while True:
            if not self._active():
                self._kick.clear()
                await self._kick.wait()
            try:
                async with asyncio.timeout(STATUS_TIMEOUT):
                    statuses = await self._engine.status()
            except Exception as err:
                self._log.debug("reading the engine's status failed: %s", describe_error(err))
            else:
                self._apply(statuses)
                await self._tell_all()
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(POLL_EVERY):
                    self._kick.clear()
                    await self._kick.wait()

    def _now(self) -> float:
        return asyncio.get_running_loop().time()

    def _active(self) -> bool:
        return self._now() < self._kicked_until or any(
            watched.status.streaming for watched in self._feeds.values()
        )

    def _wake(self) -> None:
        """Someone asked to watch: read the engine's status now, and for a while."""
        self._kicked_until = self._now() + KICK_FOR
        self._kick.set()

    def _apply(self, statuses: Mapping[str, EngineStatus]) -> None:
        for source_id, watched in self._feeds.items():
            status = statuses.get(source_id, EngineStatus(False))
            if status.streaming and not watched.status.streaming:
                watched.on_since = self._now()
                watched.failed = None
                self._log.info("stream %s on", source_id)
            elif watched.status.streaming and not status.streaming:
                lasted = self._now() - watched.on_since
                self._log.info("stream %s off after %.0f s", source_id, lasted)
            watched.status = status

    # -- the sources' status --

    async def _tell(self, source_id: str, watched: Watched) -> None:
        status = watched.stream_status(self._engine.problem)
        if status == watched.told:
            return
        try:
            await self._source(source_id).streaming(status)
        except ShelterError as err:
            self._log.debug("telling %s its status failed: %s", source_id, describe_error(err))
            return
        watched.told = status

    async def _tell_all(self) -> None:
        for source_id, watched in list(self._feeds.items()):
            await self._tell(source_id, watched)

    # -- watching (the live routes) --

    async def _open(self, source: StreamSource[State]) -> Watched:
        """The source's feed, in the engine, if it may be watched now."""
        if source.id not in self._live_sources():
            raise NotFound(f"{source.id} has no live picture")
        # Before the first sync, a viewer's feed would hand the engine part of the list; and
        # the feed is read after it, so it is no older than the one the sync asked for.
        await self._until_first_sync()
        stream = await source.stream(OWN_PICTURE)
        if not isinstance(stream, Feed):
            raise NotFound(f"{source.id} has no live picture")
        self._learn(source.id, stream)
        if self._synced is None or self._synced.get(source.id) != stream:
            with contextlib.suppress(Exception):
                await self._sync()
        if self._engine.problem:
            raise ConnectionUnavailable(self._engine.problem)
        if self._synced is None or source.id not in self._synced:
            raise ConnectionUnavailable(f"{source.id}: the engine does not have its feed yet")
        self._wake()
        return self._feeds[source.id]

    async def _until_first_sync(self) -> None:
        """Wait for the first sync, or raise `OFF` if the connection stops first."""
        async with asyncio.TaskGroup() as tasks:
            synced = tasks.create_task(self._first_sync.wait())
            stopped = tasks.create_task(self._stopped.wait())
            await asyncio.wait([synced, stopped], return_when=asyncio.FIRST_COMPLETED)
            synced.cancel()
            stopped.cancel()
        if not self._first_sync.is_set():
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
        watched = await self._open(source)
        return await self._guard(source.id, watched, self._engine.mjpeg(source.id))

    async def snapshot(self, source: StreamSource[State]) -> bytes:
        watched = await self._open(source)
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
            await self._tell(source_id, watched)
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
            await self._tell(source_id, watched)
