from shelter_core import Connection, Plugin, Settings, State
from shelter_media import (
    Feed,
    PlayerProfile,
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
    async def stream(self, request: StreamRequest) -> Stream:
        return UrlStream(url="Videos/1/stream")


class Webcam(Connection[Settings]):
    pass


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


def test_a_url_stream_is_played_from_the_start_by_default() -> None:
    stream = UrlStream(url="Videos/1/stream")
    assert (stream.start, stream.duration, stream.item, stream.transcoded) == (
        0.0,
        None,
        None,
        False,
    )
