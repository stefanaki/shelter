"""The spectrum: raw sound in, frames of band levels out; and the feed that records a
player only while someone watches it, with a double at the recorder seam."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping

import numpy as np
from core_doubles import Host
from pydantic import JsonValue
from shelter_core import Body, Connection, OperationFailed, Role, Settings
from shelter_spotify.spectrum import BANDS, FPS, HIGH_HZ, LOW_HZ, RATE, Spectrum
from shelter_spotify.spectrum_feed import SpectrumFeed

WAIT = 5.0
HOP = RATE // FPS


def sound(hz: float, seconds: float, level: float = 0.5) -> bytes:
    t = np.arange(round(RATE * seconds)) / RATE
    wave = level * np.sin(2 * np.pi * hz * t)
    return np.stack([wave, wave], axis=1).astype("<f4").tobytes()


def band_of(hz: float) -> int:
    return int(np.log(hz / LOW_HZ) / np.log(HIGH_HZ / LOW_HZ) * BANDS)


class TestSpectrum:
    def test_a_tone_lights_its_own_band(self) -> None:
        frame = Spectrum().feed(sound(1000, 0.2))

        assert frame is not None
        assert len(frame) == BANDS
        assert max(range(BANDS), key=lambda i: frame[i]) == band_of(1000)
        assert frame[band_of(100)] == 0
        assert frame[band_of(10_000)] == 0

    def test_silence_is_all_zero(self) -> None:
        assert Spectrum().feed(sound(1000, 0.1, level=0)) == [0] * BANDS

    def test_a_louder_tone_reads_higher(self) -> None:
        quiet = Spectrum().feed(sound(200, 0.2, level=0.01))
        loud = Spectrum().feed(sound(200, 0.2, level=0.3))

        assert quiet is not None and loud is not None
        assert loud[band_of(200)] > quiet[band_of(200)] > 0

    def test_a_frame_comes_once_a_thirtieth_of_a_second_has_arrived(self) -> None:
        spectrum = Spectrum()
        whole = sound(440, 1 / FPS)
        half = len(whole) // 2

        assert spectrum.feed(whole[:half]) is None
        assert spectrum.feed(whole[half:]) is not None

    def test_a_sample_split_across_chunks_is_kept(self) -> None:
        spectrum = Spectrum()
        whole = sound(440, 0.2)

        frames = [spectrum.feed(whole[i : i + 1001]) for i in range(0, len(whole), 1001)]

        assert frames[-1] == Spectrum().feed(whole)


class Client:
    """A watcher's socket: the frames it would receive."""

    def __init__(self) -> None:
        self.id = self.name = "phone"
        self.role: Role = "owner"
        self.address = None
        self.frames: asyncio.Queue[Body] = asyncio.Queue()

    def send(
        self, channel: str, msg: Mapping[str, JsonValue], *, latest: str | None = None
    ) -> None:
        assert channel == "spotify.spectrum"
        assert latest == msg["topic"]
        self.frames.put_nowait(dict(msg))

    async def request(
        self,
        channel: str,
        msg: Mapping[str, JsonValue],
        *,
        timeout: float,  # noqa: ASYNC109
    ) -> Body:
        raise NotImplementedError

    async def frame(self) -> Body:
        async with asyncio.timeout(WAIT):
            return await self.frames.get()


class FakeRecorder:
    """pw-record: plays a tone from the sink it is asked for until it is stopped, or fails
    as often as told."""

    def __init__(self, failures: int = 0, error: Exception | None = None) -> None:
        self.failures = failures
        self.error = error or OperationFailed("pw-record stopped (1)")
        self.sinks: list[str | None] = []
        self.recording = 0

    async def record(self, sink: str | None) -> AsyncIterator[bytes]:
        self.sinks.append(sink)
        if self.failures:
            self.failures -= 1
            raise self.error
        self.recording += 1
        try:
            while True:
                yield sound(1000, 1 / FPS)
                await asyncio.sleep(0.01)
        finally:
            self.recording -= 1


SINKS = {"spotify.pc": "alsa_output.usb-dac", "spotify.desk": None}


class Account(Connection[Settings]):
    async def start(self) -> None: ...


@contextlib.asynccontextmanager
async def feeding(recorder: FakeRecorder) -> AsyncGenerator[SpectrumFeed]:
    connection = Account(Host(Settings(), id="spotify"))
    feed = SpectrumFeed(
        connection, SINKS, recorder, logging.getLogger("spectrum"), retry_seconds=0.01
    )
    task = asyncio.create_task(feed.run())
    try:
        yield feed
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


async def eventually(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


class TestFeed:
    async def test_a_watched_player_s_sink_is_recorded_and_its_frames_published(self) -> None:
        recorder = FakeRecorder()
        phone = Client()
        async with feeding(recorder) as feed:
            feed.topics.opened(phone, {"do": "watch", "topic": "spotify.pc"})
            frame = await phone.frame()

        assert frame["topic"] == "spotify.pc"
        assert isinstance(frame["bands"], list) and len(frame["bands"]) == BANDS
        assert recorder.sinks == ["alsa_output.usb-dac"]

    async def test_recording_stops_with_the_last_watcher(self) -> None:
        recorder = FakeRecorder()
        phone = Client()
        async with feeding(recorder) as feed:
            feed.topics.opened(phone, {"do": "watch", "topic": "spotify.desk"})
            await phone.frame()

            feed.topics.message(phone, {"do": "unwatch", "topic": "spotify.desk"})

            await eventually(lambda: recorder.recording == 0)
        assert recorder.sinks == [None]

    async def test_a_recorder_that_fails_is_tried_again_while_watched(self) -> None:
        recorder = FakeRecorder(failures=2)
        phone = Client()
        async with feeding(recorder) as feed:
            feed.topics.opened(phone, {"do": "watch", "topic": "spotify.pc"})

            assert (await phone.frame())["topic"] == "spotify.pc"
        assert len(recorder.sinks) == 3

    async def test_a_feed_that_breaks_is_tried_again_and_never_stops_the_connection(
        self,
    ) -> None:
        recorder = FakeRecorder(failures=1, error=ValueError("cannot convert float NaN"))
        phone = Client()
        async with feeding(recorder) as feed:
            feed.topics.opened(phone, {"do": "watch", "topic": "spotify.pc"})

            assert (await phone.frame())["topic"] == "spotify.pc"
        assert len(recorder.sinks) == 2

    async def test_a_topic_that_is_not_a_soloist_player_is_not_recorded(self) -> None:
        recorder = FakeRecorder()
        async with feeding(recorder) as feed:
            feed.topics.opened(Client(), {"do": "watch", "topic": "spotify.phone"})
            await asyncio.sleep(0.05)

        assert recorder.sinks == []
