"""The media plugin's test doubles for another plugin's tests (architecture §9): a stream
source of that plugin runs beside the media connection of `live_home.running`, with this
engine in go2rtc's place."""

from collections.abc import AsyncIterator, Mapping

import pytest
from live_home import JPEG
from shelter_media import Feed
from shelter_media_plugin import live, viewers
from shelter_media_plugin.engine import EngineStatus, LiveBody


def quick_live(monkeypatch: pytest.MonkeyPatch) -> None:
    """The media connection's waits, short enough for a test."""
    monkeypatch.setattr(live, "DEBOUNCE", 0.05)
    monkeypatch.setattr(live, "POLL_EVERY", 0.02)
    monkeypatch.setattr(viewers, "WARM_UP", 0.0)


class RecordingEngine:
    """go2rtc's place, for another plugin's sources: it records each list of feeds, serves
    `JPEG` for each (and an SDP answer and one MP4 segment), and says who watches what
    `watching` set."""

    problem: str | None = None

    def __init__(self) -> None:
        self.synced: list[dict[str, Feed]] = []
        self._statuses: dict[str, EngineStatus] = {}

    def feed(self, source: str) -> Feed | None:
        return self.synced[-1].get(source) if self.synced else None

    def watching(self, source: str, viewers: int, codec: str, audio: bool) -> None:
        self._statuses[source] = EngineStatus(True, viewers=viewers, audio=audio, codec=codec)

    async def sync(self, feeds: Mapping[str, Feed]) -> None:
        self.synced.append(dict(feeds))

    async def status(self) -> Mapping[str, EngineStatus]:
        return self._statuses

    async def webrtc(self, name: str, offer: str) -> str:
        return f"answer to {offer} from {name}"

    async def mse(self, name: str, codecs: str) -> LiveBody:
        async def segments() -> AsyncIterator[bytes]:
            yield b"moof mdat"

        async def close() -> None:
            pass

        return LiveBody(segments(), f'video/mp4; codecs="{codecs}"', close)

    async def mjpeg(self, name: str) -> LiveBody:
        async def frames() -> AsyncIterator[bytes]:
            yield b"--frame\r\n" + JPEG

        async def close() -> None:
            pass

        return LiveBody(frames(), "multipart/x-mixed-replace; boundary=frame", close)

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        return JPEG
