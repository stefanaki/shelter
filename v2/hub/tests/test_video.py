"""Live video (§5.7): the stream registry, the `video` entities it keeps and the routes under
`/api/video/<entity>/`. An engine double stands in for go2rtc."""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from live import NOTES, WAIT, Running, serve
from shelter.caller import Caller
from shelter.video import VideoRegistry
from shelter.video.registry import OFF
from shelter_core import (
    Connection,
    NotFound,
    OperationFailed,
    Plugin,
    PluginContractError,
    Settings,
    action,
)
from shelter_core.video import Duplex, MjpegStream, Source, StreamStatus, Video
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

OWNER = Caller("owner", "test")
DESK = "cams.desk"
DOOR = "cams.door"
JPEG = b"\xff\xd8 a picture"


class Echo:
    """The engine's side of an MSE socket: it sends back what it gets."""

    def __init__(self) -> None:
        self._queue: asyncio.Queue[str | bytes] = asyncio.Queue()

    async def send(self, message: str | bytes) -> None:
        await self._queue.put(message)

    async def __aiter__(self) -> AsyncIterator[str | bytes]:
        while True:
            yield await self._queue.get()


class EngineDouble:
    def __init__(self) -> None:
        self.problem: str | None = None
        self.synced: list[dict[str, Source]] = []
        self.statuses: dict[str, StreamStatus] = {}
        self.warm_ups: list[float] = []
        self.failure: Exception | None = None

    async def sync(self, streams: Mapping[str, Source]) -> None:
        self.synced.append(dict(streams))

    async def status(self) -> Mapping[str, StreamStatus]:
        return dict(self.statuses)

    async def webrtc(self, name: str, offer: str) -> str:
        if self.failure is not None:
            raise self.failure
        return f"answer to {offer} from {name}"

    @asynccontextmanager
    async def mse(self, name: str) -> AsyncGenerator[Duplex]:
        yield Echo()

    async def mjpeg(self, name: str) -> MjpegStream:
        async def frames() -> AsyncIterator[bytes]:
            for n in range(3):
                yield f"--frame\r\n{name} {n}\r\n".encode()

        return MjpegStream(frames(), "multipart/x-mixed-replace; boundary=frame")

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        self.warm_ups.append(warm_up)
        return JPEG


class NoSettings(Settings):
    pass


class Cams(Connection[NoSettings]):
    async def start(self) -> None:
        desk = Source.device("/dev/video9", width=640, height=480, audio="hw:CARD=DESK")
        self.streams.publish("desk", "Desk", desk, guests=True)
        self.streams.publish("door", "Door", Source.url("rtsp://door.lan/live"))

    @action("Take the desk camera away.")
    async def unplug(self) -> None:
        self.entities.remove("desk")

    @action("Say what is wrong with the desk camera.")
    async def report(self, error: str | None) -> None:
        self.streams.report("desk", error)


CAMS = Plugin("cams", "Cameras", Cams)


def streams_plugin(engine: EngineDouble) -> Plugin:
    class Engine(Connection[NoSettings]):
        async def start(self) -> None:
            self.spawn(self.streams.serve(engine))

    return Plugin("streams", "Streams", Engine, single=True)


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(VideoRegistry, "debounce", 0.05)
    monkeypatch.setattr(VideoRegistry, "poll_every", 0.02)


@pytest.fixture
def engine() -> EngineDouble:
    return EngineDouble()


@asynccontextmanager
async def home_with(tmp_path: Path, *plugins: Plugin) -> AsyncGenerator[Running]:
    async with serve(tmp_path, [NOTES, CAMS, *plugins]) as running:
        await running.hub.connections.add("cams", {})
        await until(lambda: running.hub.state.get(DOOR) is not None)
        yield running


@pytest.fixture
async def home(tmp_path: Path, engine: EngineDouble) -> AsyncIterator[Running]:
    async with home_with(tmp_path, streams_plugin(engine)) as running:
        await until(lambda: bool(engine.synced) and engine.synced[-1].keys() == {DESK, DOOR})
        yield running


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not condition():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def video(running: Running, entity_id: str = DESK) -> Video:
    state = running.hub.state.get(entity_id)
    assert state is not None
    assert isinstance(state.value, Video)
    return state.value


@asynccontextmanager
async def http(running: Running, role: str | None = "owner") -> AsyncGenerator[httpx.AsyncClient]:
    headers = {"Authorization": f"Bearer {await running.token(role)}"} if role else {}
    async with httpx.AsyncClient(base_url=running.base, headers=headers) as client:
        yield client


async def snapshot(running: Running, entity_id: str = DESK, role: str = "owner") -> httpx.Response:
    async with http(running, role) as client:
        return await client.get(f"/api/video/{entity_id}/snapshot.jpg")


# -- publishing and state --------------------------------------------------------------


async def test_a_published_source_is_a_video_entity_the_hub_keeps(
    home: Running, engine: EngineDouble
) -> None:
    entity, _ = home.hub.operations.target(DESK)
    assert entity.type is Video
    assert entity.capabilities == {"live", "snapshot", "audio"}
    assert entity.guests
    door, _ = home.hub.operations.target(DOOR)
    assert door.capabilities == {"live", "snapshot"}
    assert not door.guests
    assert video(home) == Video(size="640x480", codec="h264", audio=True)
    assert video(home, DOOR) == Video()
    both = {
        DESK: Source.device("/dev/video9", width=640, height=480, audio="hw:CARD=DESK"),
        DOOR: Source.url("rtsp://door.lan/live"),
    }
    # Debounced: the two sources reach the engine together, never one alone.
    await until(lambda: engine.synced[-1] == both)
    assert all(synced in ({}, both) for synced in engine.synced)


async def test_the_state_follows_the_engine_while_something_streams(
    home: Running, engine: EngineDouble
) -> None:
    engine.statuses = {DESK: StreamStatus(True, 2, False, "h264")}
    assert (await snapshot(home)).status_code == 200
    await until(lambda: video(home).streaming)
    assert video(home) == Video(streaming=True, viewers=2, size="640x480", codec="h264")

    engine.statuses = {}
    await until(lambda: not video(home).streaming)
    assert video(home).viewers == 0


async def test_a_stopped_connection_takes_its_streams_from_the_engine(
    home: Running, engine: EngineDouble
) -> None:
    await home.hub.connections.set_enabled("cams", False)
    await until(lambda: engine.synced[-1] == {})


async def test_a_removed_video_entity_takes_its_stream(
    home: Running, engine: EngineDouble, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(VideoRegistry, "poll_every", 1.0)
    await home.hub.operations.run("cams.unplug", {}, OWNER)
    engine.statuses = {DESK: StreamStatus(True, 1), DOOR: StreamStatus(True, 1)}
    assert (await snapshot(home, DOOR)).status_code == 200
    # The read that dropped the desk stream updated the door too, not the next one.
    async with asyncio.timeout(0.5):
        await until(lambda: video(home, DOOR).streaming)
    await until(lambda: DESK not in engine.synced[-1])
    assert DOOR in engine.synced[-1]


async def test_a_second_engine_is_refused(home: Running) -> None:
    with pytest.raises(PluginContractError, match="another engine"):
        await home.hub.video.serve(EngineDouble())


async def test_a_plugin_reports_what_is_wrong_with_its_source(home: Running) -> None:
    await home.hub.operations.run("cams.report", {"error": "the camera is unplugged"}, OWNER)
    assert video(home).error == "the camera is unplugged"
    response = await snapshot(home)
    assert response.status_code == 503
    assert response.json() == {"detail": "the camera is unplugged"}

    await home.hub.operations.run("cams.report", {"error": None}, OWNER)
    assert video(home).error is None
    assert (await snapshot(home)).status_code == 200


async def test_without_the_engine_nothing_streams(tmp_path: Path) -> None:
    async with home_with(tmp_path) as running:
        assert video(running).error == OFF
        assert (await snapshot(running)).status_code == 503


async def test_an_engine_problem_is_every_stream_s_error(
    tmp_path: Path, engine: EngineDouble
) -> None:
    engine.problem = "go2rtc is not installed"
    async with home_with(tmp_path, streams_plugin(engine)) as running:
        await until(lambda: video(running).error == "go2rtc is not installed")
        response = await snapshot(running)
        assert response.status_code == 503
        assert response.json() == {"detail": "go2rtc is not installed"}


async def test_a_failed_engine_call_is_the_error_until_it_streams(
    home: Running, engine: EngineDouble
) -> None:
    engine.failure = RuntimeError("no free encoder")
    async with http(home) as client:
        response = await client.post(f"/api/video/{DESK}/webrtc", json={"sdp": "offer"})
    assert response.status_code == 500
    assert video(home).error == "no free encoder"

    engine.statuses = {DESK: StreamStatus(True, 1)}
    assert (await snapshot(home)).status_code == 200
    await until(lambda: video(home).streaming)
    assert video(home).error is None


async def test_an_engine_refusal_is_the_streams_error_only_when_it_failed(
    home: Running, engine: EngineDouble
) -> None:
    engine.failure = NotFound("no such stream yet")
    async with http(home) as client:
        response = await client.post(f"/api/video/{DESK}/webrtc", json={"sdp": "offer"})
    assert response.status_code == 404
    assert video(home).error is None

    engine.failure = OperationFailed("the camera is busy")
    async with http(home) as client:
        response = await client.post(f"/api/video/{DESK}/webrtc", json={"sdp": "offer"})
    assert response.status_code == 500
    assert video(home).error == "the camera is busy"


# -- who may watch ---------------------------------------------------------------------


async def test_a_guest_watches_only_what_it_may_see(home: Running) -> None:
    assert (await snapshot(home, DESK, "guest")).status_code == 200
    assert (await snapshot(home, DOOR, "guest")).status_code == 404
    assert (await snapshot(home, DOOR, "owner")).status_code == 200
    assert (await snapshot(home, "notes.diary", "owner")).status_code == 404
    async with http(home, None) as client:
        assert (await client.get(f"/api/video/{DESK}/snapshot.jpg")).status_code == 401


async def test_a_stopped_camera_is_unavailable_to_owners_and_unknown_to_guests(
    home: Running,
) -> None:
    await home.hub.connections.set_enabled("cams", False)
    assert (await snapshot(home, DESK, "owner")).status_code == 503
    assert (await snapshot(home, DESK, "guest")).status_code == 404


# -- the routes ------------------------------------------------------------------------


async def test_webrtc_relays_the_offer_and_the_answer(home: Running) -> None:
    async with http(home) as client:
        response = await client.post(f"/api/video/{DESK}/webrtc", json={"sdp": "v=0 offer"})
    assert response.status_code == 200
    assert response.json() == {"sdp": f"answer to v=0 offer from {DESK}"}
    assert response.headers["cache-control"] == "no-store"


async def test_mjpeg_relays_the_engine_s_stream(home: Running) -> None:
    async with http(home) as client:
        response = await client.get(f"/api/video/{DESK}/mjpeg")
    assert response.status_code == 200
    assert response.headers["content-type"] == "multipart/x-mixed-replace; boundary=frame"
    assert response.content == b"".join(f"--frame\r\n{DESK} {n}\r\n".encode() for n in range(3))


async def test_a_snapshot_lets_a_cold_camera_warm_up(home: Running, engine: EngineDouble) -> None:
    response = await snapshot(home)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.content == JPEG

    engine.statuses = {DESK: StreamStatus(True, 1)}
    await until(lambda: video(home).streaming)
    await snapshot(home)
    assert engine.warm_ups == [VideoRegistry.warm_up, 0.0]


async def test_mse_relays_messages_both_ways(home: Running) -> None:
    token = await home.token()
    url = home.url.replace("/api/ws", f"/api/video/{DESK}/mse")
    async with connect(url, additional_headers={"Authorization": f"Bearer {token}"}) as ws:
        await ws.send('{"type": "mse", "value": "avc1"}')
        assert await ws.recv() == '{"type": "mse", "value": "avc1"}'
        await ws.send(b"\x00\x01")
        assert await ws.recv() == b"\x00\x01"


async def test_mse_refuses_with_the_http_status_as_close_code(home: Running) -> None:
    token = await home.token("guest")
    url = home.url.replace("/api/ws", f"/api/video/{DOOR}/mse")
    async with connect(url, additional_headers={"Authorization": f"Bearer {token}"}) as ws:
        with pytest.raises(ConnectionClosed) as closed:
            await ws.recv()
    assert closed.value.rcvd is not None
    assert closed.value.rcvd.code == 4404
