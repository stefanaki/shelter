from collections.abc import AsyncIterator, Mapping

import pytest
from shelter_core import Connection, NotFound, Plugin, Settings, State
from shelter_media import (
    Feed,
    PlayerProfile,
    Relayed,
    Stream,
    StreamRequest,
    StreamSource,
    StreamStatus,
    UrlStream,
)


class CameraState(State):
    viewers: int = 0
    error: str | None = None


class Camera(StreamSource[CameraState], package="webcam"):
    async def stream(self, request: StreamRequest) -> Stream:
        return Feed.device("/dev/video0", input="h264")

    async def streaming(self, status: StreamStatus) -> None:
        self.state = CameraState(viewers=status.viewers, error=status.error)


class Films(StreamSource[State], package="box"):
    """A plain stream source that gives a URL stream, so it relays its paths."""

    async def stream(self, request: StreamRequest) -> Stream:
        return UrlStream(url="Videos/1/stream")

    async def relay(self, path: str, query: str, headers: Mapping[str, str]) -> Relayed:
        async def body() -> AsyncIterator[bytes]:
            yield f"{path}?{query} {headers['Range']}".encode()

        async def close() -> None: ...

        return Relayed(206, {"Content-Type": "video/mp4"}, body(), close)


class Webcam(Connection[Settings]):
    async def start(self) -> None: ...


BROWSER = PlayerProfile(
    name="browser", containers=("mp4",), video_codecs=("h264",), audio_codecs=("aac",)
)


def test_a_stream_source_is_a_type_with_no_operations() -> None:
    assert Camera.types == ("webcam.camera", "media.stream_source")
    assert dict(Plugin("webcam", "Webcam", Webcam, types=[Camera]).operations) == {}


async def test_a_camera_streams_a_feed_and_keeps_its_status() -> None:
    camera = Camera("desk", name="Desk")
    assert await camera.stream(StreamRequest(profile=BROWSER)) == Feed(
        "device", "/dev/video0", "copy", 1280, 720, 30, "h264"
    )
    await camera.streaming(StreamStatus(streaming=True, viewers=2, codec="h264"))
    assert camera.state == CameraState(viewers=2)


async def test_a_source_that_gives_a_url_stream_relays_its_paths() -> None:
    films = Films("films", name="Films")
    stream = await films.stream(StreamRequest(profile=BROWSER))
    assert isinstance(stream, UrlStream)
    relayed = await films.relay(stream.url, "static=true", {"Range": "bytes=0-"})
    assert relayed.status == 206
    assert [chunk async for chunk in relayed.body] == [b"Videos/1/stream?static=true bytes=0-"]


async def test_a_source_relays_nothing_by_default() -> None:
    with pytest.raises(NotFound, match="Desk relays no streams"):
        await Camera("desk", name="Desk").relay("x", "", {})


async def test_a_source_may_leave_out_its_status() -> None:
    films = Films("films", name="Films")
    await films.streaming(StreamStatus(streaming=True, viewers=1))
    assert films.status is None


def test_a_camera_copies_h264_and_encodes_anything_else() -> None:
    assert Feed.device("/dev/video0", input="h264").encode == "copy"
    camera = Feed.device("/dev/video0", width=640, height=480, audio="hw:CARD=C")
    assert camera.encode == "h264"
    assert camera.size == "640x480"
    assert camera.has_audio
    network = Feed.url("rtsp://door/live")
    assert (network.kind, network.target, network.encode) == ("url", "rtsp://door/live", "copy")
    assert network.size is None
    assert not network.has_audio


def test_a_sound_feed_has_sound_and_no_picture() -> None:
    sound = Feed.sound("shelter_tv.monitor")
    assert (sound.kind, sound.target) == ("sound", "shelter_tv.monitor")
    assert sound.has_audio
    assert not sound.has_picture
    assert sound.size is None
    assert Feed.url("rtsp://door/live").has_picture


def test_a_url_stream_is_played_from_the_start_by_default() -> None:
    stream = UrlStream(url="Videos/1/stream")
    assert (stream.start, stream.duration, stream.item, stream.transcoded) == (
        0.0,
        None,
        None,
        False,
    )
