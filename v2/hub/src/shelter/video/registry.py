"""The stream registry (§5.7): published sources, each `video` entity's state, who may watch,
and the engine the streams plugin attaches."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncGenerator, Awaitable, Mapping
from contextlib import AsyncExitStack, asynccontextmanager
from typing import ClassVar

from shelter_core import (
    ConnectionUnavailable,
    EntityHandle,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PluginContractError,
    ShelterError,
    describe_error,
)
from shelter_core.video import Duplex, Engine, MjpegStream, Source, StreamStatus, Video

from shelter.caller import Role
from shelter.operations import Operations

log = logging.getLogger(__name__)

OFF = "streams are off: the streams connection is not running"
SYNC_TIMEOUT = 60.0  # the engine may restart its process
STATUS_TIMEOUT = 5.0
OPEN_TIMEOUT = 20.0  # an answer, the first bytes or a picture from a cold source
RETRY_SYNC = 5.0


class _Published:
    def __init__(self, source: Source, handle: EntityHandle[Video]) -> None:
        self.source = source
        self.handle = handle
        self.status = StreamStatus(False)
        self.on_since = 0.0
        self.reported: str | None = None  # the plugin's word on what is wrong
        self.failed: str | None = None  # the last viewer request's failure, until it streams


class VideoRegistry:
    """Every published stream, who may watch it, and its `video` entity's state."""

    # Class settings, so tests can shorten them.
    debounce: ClassVar[float] = 1.0  # quiet before the engine's list is rewritten
    poll_every: ClassVar[float] = 2.0  # status reads while something streams
    kick_for: ClassVar[float] = 15.0  # after a request to watch, poll this long anyway
    settle_wait: ClassVar[float] = 20.0  # the first sync waits this long at most to settle
    warm_up: ClassVar[float] = 1.0  # a cold camera runs this long before a snapshot

    def __init__(self, operations: Operations) -> None:
        self._operations = operations
        self._published: dict[str, _Published] = {}
        self._engine: Engine | None = None
        self._changed = asyncio.Event()  # the list changed: the engine needs a sync
        self._kick = asyncio.Event()  # someone asked to watch: poll now
        self._kicked_until = 0.0
        self._settled = asyncio.Event()

    # -- publishing (a connection's `self.streams`) --

    def publish(self, entity_id: str, source: Source, handle: EntityHandle[Video]) -> None:
        old = self._published.get(entity_id)
        if old is not None and old.source == source:
            old.handle = handle
            self._write(entity_id, old)
            return
        published = self._published[entity_id] = _Published(source, handle)
        self._write(entity_id, published)
        self._changed.set()
        # A restarted connection's viewers may still watch: read the status again.
        self._wake()

    def unpublish(self, entity_id: str) -> None:
        if self._published.pop(entity_id, None) is not None:
            self._changed.set()

    def report(self, entity_id: str, error: str | None) -> None:
        published = self._published.get(entity_id)
        if published is None:
            raise PluginContractError(f"{entity_id}: publish it before reporting on it")
        if published.reported != error:
            published.reported = error
            self._write(entity_id, published)

    def settle(self) -> None:
        """The hub's connections have had their first start: the engine may sync."""
        self._settled.set()

    # -- the engine --

    async def serve(self, engine: Engine) -> None:
        """Keep `engine`'s streams in line with what is published, and the entities' state
        in line with what it says, until cancelled."""
        if self._engine is not None:
            raise PluginContractError("another engine serves the streams")
        self._engine = engine
        self._changed.set()
        self._write_all()
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self._sync_loop(engine))
                tasks.create_task(self._poll_loop(engine))
        finally:
            self._engine = None
            for published in self._published.values():
                published.status = StreamStatus(False)
            self._write_all()

    async def _sync_loop(self, engine: Engine) -> None:
        # A start must not hand the engine half the list: it may restart on every change.
        with contextlib.suppress(TimeoutError):
            async with asyncio.timeout(self.settle_wait):
                await self._settled.wait()
        while True:
            await self._changed.wait()
            # Several connections publish one after another: wait until they are done.
            while True:
                self._changed.clear()
                await asyncio.sleep(self.debounce)
                if not self._changed.is_set():
                    break
            try:
                async with asyncio.timeout(SYNC_TIMEOUT):
                    await engine.sync({i: p.source for i, p in self._published.items()})
            except Exception as err:
                log.warning("updating the engine's streams failed: %s", describe_error(err))
                self._changed.set()
                self._write_all()
                await asyncio.sleep(RETRY_SYNC)
            self._write_all()

    async def _poll_loop(self, engine: Engine) -> None:
        while True:
            if not self._active():
                self._kick.clear()
                await self._kick.wait()
            try:
                async with asyncio.timeout(STATUS_TIMEOUT):
                    statuses = await engine.status()
            except Exception as err:
                log.debug("reading the engine's status failed: %s", describe_error(err))
            else:
                self._apply(statuses)
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(self.poll_every):
                    self._kick.clear()
                    await self._kick.wait()

    def _now(self) -> float:
        return asyncio.get_running_loop().time()

    def _active(self) -> bool:
        return self._now() < self._kicked_until or any(
            p.status.streaming for p in self._published.values()
        )

    def _wake(self) -> None:
        """Someone asked to watch: read the engine's status now, and for a while."""
        self._kicked_until = self._now() + self.kick_for
        self._kick.set()

    def _apply(self, statuses: Mapping[str, StreamStatus]) -> None:
        for entity_id, published in list(self._published.items()):
            status = statuses.get(entity_id, StreamStatus(False))
            was = published.status.streaming
            if status.streaming and not was:
                published.on_since = self._now()
                published.failed = None
                log.info("stream %s on", entity_id)
            elif was and not status.streaming:
                lasted = self._now() - published.on_since
                log.info("stream %s off after %.0f s", entity_id, lasted)
            published.status = status
            # Also when only the engine's problem changed; an equal value sets nothing.
            self._write(entity_id, published)

    # -- state --

    def _error(self, published: _Published) -> str | None:
        if published.reported or published.failed:
            return published.reported or published.failed
        if self._engine is None:
            return OFF
        return self._engine.problem

    def _write(self, entity_id: str, published: _Published) -> None:
        status, source = published.status, published.source
        value = Video(
            streaming=status.streaming,
            viewers=status.viewers,
            size=source.size,
            codec=status.codec or ("h264" if source.encode == "h264" else None),
            audio=source.has_audio if status.audio is None else status.audio,
            error=self._error(published),
        )
        try:
            published.handle.set(value)
        except PluginContractError:
            # Its plugin removed the entity: the stream goes with it.
            self.unpublish(entity_id)

    def _write_all(self) -> None:
        for entity_id, published in list(self._published.items()):
            self._write(entity_id, published)

    # -- watching (the video routes) --

    def _check(self, entity_id: str, role: Role) -> tuple[_Published, Engine]:
        """The stream and the engine to watch `entity_id` through, if `role` may now."""
        try:
            entity, _ = self._operations.target(entity_id)
        except ConnectionUnavailable:
            # A guest learns nothing of what it cannot see.
            if role == "guest":
                raise NotFound(f"no video {entity_id!r}") from None
            raise
        if not issubclass(entity.type, Video) or (role == "guest" and not entity.guests):
            raise NotFound(f"no video {entity_id!r}")
        published = self._published.get(entity_id)
        if published is None:
            raise ConnectionUnavailable(f"{entity_id} has no source")
        if published.reported:
            raise ConnectionUnavailable(published.reported)
        engine = self._engine
        if engine is None:
            raise ConnectionUnavailable(OFF)
        if engine.problem:
            raise ConnectionUnavailable(engine.problem)
        self._wake()
        return published, engine

    async def webrtc(self, entity_id: str, role: Role, offer: str) -> str:
        published, engine = self._check(entity_id, role)
        return await self._guard(entity_id, published, engine.webrtc(entity_id, offer))

    async def mjpeg(self, entity_id: str, role: Role) -> MjpegStream:
        published, engine = self._check(entity_id, role)
        return await self._guard(entity_id, published, engine.mjpeg(entity_id))

    async def snapshot(self, entity_id: str, role: Role) -> bytes:
        published, engine = self._check(entity_id, role)
        warm_up = 0.0 if published.status.streaming else self.warm_up
        work = engine.snapshot(entity_id, warm_up)
        return await self._guard(entity_id, published, work, warm_up)

    @asynccontextmanager
    async def mse(self, entity_id: str, role: Role) -> AsyncGenerator[Duplex]:
        published, engine = self._check(entity_id, role)
        async with AsyncExitStack() as stack:
            opening = stack.enter_async_context(engine.mse(entity_id))
            yield await self._guard(entity_id, published, opening)

    async def _guard[T](
        self, entity_id: str, published: _Published, work: Awaitable[T], extra: float = 0.0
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
            published.failed = message or describe_error(err)
            if self._published.get(entity_id) is published:
                self._write(entity_id, published)
            log.warning("stream %s: %s", entity_id, published.failed)
            failure = OperationTimeout if isinstance(err, TimeoutError) else OperationFailed
            raise failure(f"{entity_id}: {published.failed}") from err
