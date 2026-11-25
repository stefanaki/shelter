"""The `<connection>.spectrum` topics (architecture §4.5): each Soloist player's sound as
band frames, recorded only while someone watches it."""

import asyncio
import logging
from collections.abc import Mapping

from pydantic import JsonValue
from shelter_core import (
    ChannelClient,
    Connection,
    Settings,
    ShelterError,
    Topics,
    describe_error,
)

from shelter_spotify.recorder import Recorder
from shelter_spotify.spectrum import Spectrum

RETRY_SECONDS = 5.0


class SpectrumFeed:
    """The channel `spectrum` of `connection`. `sinks` maps each Soloist player's entity id
    to the PipeWire sink it plays to (None: the default output). Those ids are the topics;
    a guest may watch only those of players the owner left visible to guests."""

    def __init__(
        self,
        connection: Connection[Settings],
        sinks: Mapping[str, str | None],
        recorder: Recorder,
        log: logging.Logger,
        *,
        retry_seconds: float = RETRY_SECONDS,
    ) -> None:
        self._hub = connection.hub
        self._sinks = dict(sinks)
        self._recorder = recorder
        self._log = log
        self._retry = retry_seconds
        self._changed = asyncio.Event()
        self.topics = Topics(connection, "spectrum", self._watch_changed, allowed=self._may_watch)

    async def run(self) -> None:
        """Record each watched player until cancelled."""
        recording: dict[str, asyncio.Task[None]] = {}
        async with asyncio.TaskGroup() as tasks:
            while True:
                await self._changed.wait()
                self._changed.clear()
                watched = self.topics.watched()
                for topic in recording.keys() - watched:
                    recording.pop(topic).cancel()
                for topic in watched - recording.keys():
                    recording[topic] = tasks.create_task(self._record(topic))

    async def _record(self, topic: str) -> None:
        sink = self._sinks[topic]
        told = False  # a failure that repeats is logged once
        while True:
            spectrum = Spectrum()
            try:
                async for chunk in self._recorder.record(sink):
                    if (frame := spectrum.feed(chunk)) is not None:
                        bands: list[JsonValue] = [*frame]
                        self.topics.publish(topic, {"bands": bands})
                        told = False
            except ShelterError as e:
                if not told:
                    self._log.warning("no spectrum for %s: %s", topic, describe_error(e))
            except Exception:
                # The spectrum is a view: its failure must not stop the connection.
                if not told:
                    self._log.exception("the spectrum of %s failed", topic)
            told = True
            await asyncio.sleep(self._retry)

    def _watch_changed(self, topic: str, watched: bool) -> None:
        self._changed.set()

    def _may_watch(self, client: ChannelClient, topic: str) -> bool:
        if topic not in self._sinks:
            return False
        if client.role == "owner":
            return True
        return any(info.id == topic and info.guests for info in self._hub.entities())
