"""Live pictures through the media connection (§7.2): each stream source's feed in the engine,
what the source is told of it, who may watch, and the routes `live/<source>/mjpeg` and
`live/<source>/snapshot.jpg`."""

import asyncio
from collections.abc import AsyncIterator, Mapping
from pathlib import Path

import httpx
import pytest
from fake_systemd import FakeSystemd
from hub_http import bearer, hub_app, served
from live_home import (
    DESK,
    DOOR,
    DOOR_FEED,
    JPEG,
    UNIT,
    Camera,
    CameraState,
    Cams,
    Cinema,
    FakeGo2rtc,
    FakeMachine,
    Films,
    Home,
    Notes,
    go2rtc_at,
    running,
    until,
)
from pydantic import JsonValue
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    NotFound,
    OperationFailed,
    Plugin,
    Settings,
)
from shelter_media import Feed, StreamStatus
from shelter_media_plugin import live, viewers
from shelter_media_plugin.engine import EngineStatus, LiveBody
from shelter_media_plugin.go2rtc_config import MJPEG

STREAMING: dict[str, JsonValue] = {
    DESK: {"producers": [{"url": "exec:…", "medias": ["video, recvonly, H264"]}], "consumers": [{}]}
}


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(live, "DEBOUNCE", 0.05)
    monkeypatch.setattr(live, "POLL_EVERY", 0.02)
    monkeypatch.setattr(live, "RETRY_SYNC", 0.02)
    monkeypatch.setattr(viewers, "WARM_UP", 0.05)


@pytest.fixture
def go2rtc(tmp_path: Path) -> FakeGo2rtc:
    return go2rtc_at(tmp_path)


@pytest.fixture
async def home(tmp_path: Path, go2rtc: FakeGo2rtc) -> AsyncIterator[Home]:
    async with running(tmp_path, go2rtc, FakeSystemd(), FakeMachine()) as found:
        await found.hub.start("cams", "cams", Cams)
        await found.hub.start("notes", "notes", Notes)
        await until(lambda: found.synced() == {DESK, DOOR})
        yield found


def feeds(go2rtc: FakeGo2rtc) -> set[str]:
    streams = go2rtc.config()["streams"]
    assert isinstance(streams, dict)
    return {name for name in streams if "@" not in name}


# -- the feeds and what their sources are told -----------------------------------------


async def test_a_source_s_feed_goes_to_the_engine_and_the_source_learns_its_picture(
    home: Home,
) -> None:
    await until(lambda: home.told() is not None and home.told(DOOR) is not None)
    assert home.live() == StreamStatus(streaming=False, size="1280x720", codec="h264", audio=True)
    assert home.live(DOOR) == StreamStatus(streaming=False, audio=False)


async def test_two_sources_reach_the_engine_together(tmp_path: Path, go2rtc: FakeGo2rtc) -> None:
    systemd = FakeSystemd()
    async with running(tmp_path, go2rtc, systemd, FakeMachine()) as home:
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})
    # Debounced: the two feeds came within the quiet time, and go2rtc started once.
    assert len([c for c in systemd.commands if c[0] == "systemd-run"]) == 1


async def test_a_library_is_never_asked_for_a_picture(tmp_path: Path, go2rtc: FakeGo2rtc) -> None:
    Films.asked = 0
    async with running(tmp_path, go2rtc, FakeSystemd(), FakeMachine()) as home:
        await home.hub.start("films", "films", Cinema)
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})
        assert (await home.snapshot("films.shared")).status_code == 404
    assert Films.asked == 0


async def test_the_status_follows_the_engine_while_something_streams(home: Home) -> None:
    home.go2rtc.streams = dict(STREAMING)
    assert (await home.snapshot()).status_code == 200
    await until(lambda: home.live().streaming)
    assert home.live() == StreamStatus(
        streaming=True, viewers=1, size="1280x720", codec="h264", audio=False
    )

    home.go2rtc.streams = {}
    await until(lambda: not home.live().streaming)
    assert home.live().viewers == 0


async def test_a_stopped_connection_takes_its_feeds_from_the_engine(home: Home) -> None:
    await home.hub.supervisor.set_enabled("cams", False)
    await until(lambda: home.synced() == set())


async def test_a_removed_source_takes_its_feed(home: Home) -> None:
    home.cams().remove("desk")
    await until(lambda: home.synced() == {DOOR})


async def test_a_changed_feed_reaches_the_engine_when_a_viewer_asks(home: Home) -> None:
    home.cams().camera("door").feed = Feed.url("rtsp://door.lan/other")
    assert (await home.snapshot(DOOR)).status_code == 200
    streams = home.go2rtc.config()["streams"]
    assert isinstance(streams, dict)
    assert streams[DOOR] == "rtsp://door.lan/other"


async def test_a_sound_feed_has_no_picture_to_show(home: Home) -> None:
    home.cams().camera("door").feed = Feed.sound("shelter_tv.monitor")
    refused = await home.snapshot(DOOR)
    assert refused.status_code == 400
    assert refused.json() == {"detail": f"{DOOR} has sound and no picture"}
    assert (await home.get(f"live/{DOOR}/mjpeg")).status_code == 400


async def test_a_sound_source_reaches_the_engine_with_sound_and_no_picture(home: Home) -> None:
    radio = Camera("radio", name="Radio", feed=Feed.sound("shelter_tv.monitor"))
    home.cams().add(radio).state = CameraState()
    await until(lambda: home.told("cams.radio") is not None)
    assert home.told("cams.radio") == StreamStatus(streaming=False, audio=True)
    streams = home.go2rtc.config()["streams"]
    assert isinstance(streams, dict)
    assert "-f pulse -i shelter_tv.monitor" in str(streams["cams.radio"])
    assert "cams.radio" + MJPEG not in streams


async def test_a_source_refuses_viewers_by_raising_from_stream(home: Home) -> None:
    home.cams().camera("desk").refusal = "the camera is unplugged"
    response = await home.snapshot()
    assert response.status_code == 503
    assert response.json() == {"detail": "the camera is unplugged"}
    # The feed stays in the engine: go2rtc does not restart while the camera is away.
    assert home.synced() == {DESK, DOOR}

    home.cams().camera("desk").refusal = None
    assert (await home.snapshot()).status_code == 200


async def test_an_engine_problem_is_every_stream_s_error(
    tmp_path: Path, go2rtc: FakeGo2rtc
) -> None:
    machine = FakeMachine(programs={"ffmpeg"})
    async with running(tmp_path, go2rtc, FakeSystemd(), machine, {"go2rtc": "nowhere"}) as home:
        await home.hub.start("cams", "cams", Cams)
        problem = "go2rtc is not installed (looked for nowhere)"
        await until(
            lambda: home.told() is not None and (home.live().error or "").startswith(problem)
        )
        await until(lambda: (home.live(DOOR).error or "").startswith(problem))
        response = await home.snapshot()
        assert response.status_code == 503
        assert response.json()["detail"].startswith(problem)


async def test_a_failed_engine_call_is_the_error_until_it_streams(home: Home) -> None:
    home.go2rtc.frame = httpx.Response(500, text="no free encoder")
    assert (await home.snapshot()).status_code == 502
    assert home.live().error == "go2rtc gave no picture (500)"

    home.go2rtc.frame = httpx.Response(200, content=JPEG)
    home.go2rtc.streams = dict(STREAMING)
    assert (await home.snapshot()).status_code == 200
    await until(lambda: home.live().streaming)
    assert home.live().error is None


async def test_an_engine_that_does_not_answer_is_the_stream_s_error(
    home: Home, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(viewers, "OPEN_TIMEOUT", 0.05)
    monkeypatch.setattr(viewers, "WARM_UP", 0.0)

    home.go2rtc.frame = httpx.Response(200, stream=_Slow())
    assert (await home.snapshot()).status_code == 504
    assert home.live().error == "the engine did not answer"


class _Slow(httpx.AsyncByteStream):
    async def __aiter__(self) -> AsyncIterator[bytes]:
        await asyncio.sleep(1)
        yield JPEG


# -- the first start -------------------------------------------------------------------


class SlowCams(Connection[Settings]):
    """Cameras whose connection takes a while to start."""

    takes = 0.5

    async def start(self) -> None:
        await asyncio.sleep(SlowCams.takes)
        self.add(Camera("hall", name="Hall", feed=DOOR_FEED)).state = CameraState()


SLOW_CAMS = Plugin("slowcams", "Slow cameras", SlowCams, types=[Camera])


async def test_after_a_restart_go2rtc_gets_every_feed_at_once(
    tmp_path: Path, go2rtc: FakeGo2rtc
) -> None:
    systemd = FakeSystemd()
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.start("cams", "cams", Cams)
        await home.hub.start("slowcams", "slowcams", SlowCams)
        await until(lambda: home.synced() == {DESK, DOOR, "slowcams.hall"})
        unit = systemd.units[UNIT]

    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.until_status("cams", "running")
        # A viewer before the slow cameras come waits for the first sync.
        snapshot = asyncio.create_task(home.snapshot())
        await home.hub.until_status("slowcams", "running")
        assert (await snapshot).status_code == 200
        await asyncio.sleep(0.3)
        # The cameras came at different times; go2rtc was handed only the whole list.
        assert systemd.units[UNIT] is unit
        assert feeds(go2rtc) == {DESK, DOOR, "slowcams.hall"}


async def test_a_camera_connection_that_fails_to_start_does_not_hold_up_the_others(
    tmp_path: Path, go2rtc: FakeGo2rtc, monkeypatch: pytest.MonkeyPatch
) -> None:
    systemd = FakeSystemd()
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.start("cams", "cams", Cams)
        await home.hub.start("slowcams", "slowcams", SlowCams)
        await until(lambda: home.synced() == {DESK, DOOR, "slowcams.hall"})

    monkeypatch.setattr(Cams, "broken", True)
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        # Well within the 20 s wait: the failed start leaves its cameras offline.
        await until(lambda: home.synced() == {"slowcams.hall"})


async def test_a_viewer_before_the_first_sync_gets_the_feed_the_sync_had(
    tmp_path: Path, go2rtc: FakeGo2rtc
) -> None:
    systemd = FakeSystemd()
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.start("cams", "cams", Cams)
        await home.hub.start("slowcams", "slowcams", SlowCams)
        await until(lambda: home.synced() == {DESK, DOOR, "slowcams.hall"})

    restart = len(systemd.commands)
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.until_status("cams", "running")
        snapshot = asyncio.create_task(home.snapshot(DOOR))
        await asyncio.sleep(0.1)
        # The feed changes while the viewer waits: the first sync takes the new one, and so
        # does the viewer.
        home.cams().camera("door").feed = Feed.url("rtsp://door.lan/other")
        assert (await snapshot).status_code == 200
        await asyncio.sleep(0.3)
        streams = go2rtc.config()["streams"]
        assert isinstance(streams, dict) and streams[DOOR] == "rtsp://door.lan/other"
        assert len([c for c in systemd.commands[restart:] if c[0] == "systemd-run"]) == 1


async def test_a_viewer_waiting_for_the_first_sync_hears_when_the_media_connection_stops(
    tmp_path: Path, go2rtc: FakeGo2rtc, monkeypatch: pytest.MonkeyPatch
) -> None:
    systemd = FakeSystemd()
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.start("cams", "cams", Cams)
        await home.hub.start("slowcams", "slowcams", SlowCams)
        await until(lambda: home.synced() == {DESK, DOOR, "slowcams.hall"})

    monkeypatch.setattr(SlowCams, "takes", 60.0)
    async with running(tmp_path, go2rtc, systemd, FakeMachine(), plugins=[SLOW_CAMS]) as home:
        await home.hub.until_status("cams", "running")
        snapshot = asyncio.create_task(home.snapshot())
        await asyncio.sleep(0.1)
        assert not snapshot.done()
        await home.hub.supervisor.set_enabled("media", False)
        async with asyncio.timeout(1.0):
            response = await snapshot
        assert response.status_code == 503
        assert response.json() == {"detail": live.OFF}


# -- who may watch ---------------------------------------------------------------------


async def test_a_guest_watches_only_what_it_may_see(home: Home) -> None:
    assert (await home.snapshot(DESK, "guest")).status_code == 200
    assert (await home.snapshot(DOOR, "guest")).status_code == 404
    assert (await home.snapshot(DOOR, "owner")).status_code == 200
    assert (await home.snapshot("notes.diary", "owner")).status_code == 404
    assert (await home.snapshot("notes.diary", "guest")).status_code == 404
    anonymous = await home.http.get(f"/c/media/live/{DESK}/snapshot.jpg")
    assert anonymous.status_code == 401


async def test_a_stopped_camera_is_unavailable_to_owners_and_unknown_to_guests(
    home: Home, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Cams, "broken", True)
    await home.hub.supervisor.change("cams", {})
    await home.hub.until_status("cams", "error")
    assert (await home.snapshot(DESK, "owner")).status_code == 503
    assert (await home.snapshot(DESK, "guest")).status_code == 404
    with pytest.raises(ConnectionUnavailable):
        await home.webrtc(DESK, "owner")
    with pytest.raises(NotFound):
        await home.webrtc(DESK, "guest")


async def test_when_the_media_connection_stops_its_sources_hear_it(home: Home) -> None:
    await until(lambda: home.told() is not None)
    await home.hub.supervisor.set_enabled("media", False)
    await until(lambda: home.live().error == live.OFF)
    assert not home.live().streaming


# -- the routes ------------------------------------------------------------------------


async def test_the_mjpeg_body_from_go2rtc_closes_once_it_is_read(home: Home) -> None:
    assert (await home.get(f"live/{DESK}/mjpeg")).status_code == 200
    await until(lambda: home.go2rtc.mjpeg_closed == 1)


async def test_the_mjpeg_body_from_go2rtc_closes_when_the_viewer_goes(
    tmp_path: Path, go2rtc: FakeGo2rtc
) -> None:
    go2rtc.endless = True
    async with running(tmp_path, go2rtc, FakeSystemd(), FakeMachine()) as home:
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})
        owner = await bearer(home.hub)
        async with (
            served(hub_app(home.hub)) as base,
            httpx.AsyncClient(base_url=base) as http,
            http.stream("GET", f"/c/media/live/{DESK}/mjpeg", headers=owner) as response,
        ):
            async for _ in response.aiter_raw():
                break
        await until(lambda: go2rtc.mjpeg_closed == 1)


class EngineDouble:
    """An engine that answers each viewer, or fails with `failure`."""

    problem: str | None = None

    def __init__(self) -> None:
        self.failure: Exception | None = None
        self.closed = 0

    async def sync(self, feeds: Mapping[str, Feed]) -> None:
        pass

    async def status(self) -> Mapping[str, EngineStatus]:
        return {}

    async def webrtc(self, name: str, offer: str) -> str:
        self._refuse()
        return f"answer to {offer} from {name}"

    async def mse(self, name: str, codecs: str) -> LiveBody:
        self._refuse()

        async def segments() -> AsyncIterator[bytes]:
            for n in range(3):
                yield f"{name} {n}".encode()

        return LiveBody(segments(), f'video/mp4; codecs="{codecs}"', self._close)

    async def mjpeg(self, name: str) -> LiveBody:
        self._refuse()
        raise NotImplementedError

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        self._refuse()
        return JPEG

    def _refuse(self) -> None:
        if self.failure is not None:
            raise self.failure

    async def _close(self) -> None:
        self.closed += 1


@pytest.fixture
async def on_double(tmp_path: Path, go2rtc: FakeGo2rtc) -> AsyncIterator[tuple[Home, EngineDouble]]:
    engine = EngineDouble()
    async with running(tmp_path, go2rtc, FakeSystemd(), FakeMachine(), engine=engine) as home:
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.told() is not None)
        yield home, engine


async def test_an_engine_refusal_is_the_streams_error_only_when_it_failed(
    on_double: tuple[Home, EngineDouble],
) -> None:
    home, engine = on_double
    engine.failure = NotFound("no such stream yet")
    with pytest.raises(NotFound):
        await home.webrtc()
    assert (await home.snapshot()).status_code == 404
    assert home.live().error is None

    engine.failure = OperationFailed("the camera is busy")
    with pytest.raises(OperationFailed, match="the camera is busy"):
        await home.webrtc()
    assert home.live().error == "the camera is busy"
    assert (await home.snapshot()).status_code == 502


async def test_webrtc_relays_the_offer_and_the_answer(
    on_double: tuple[Home, EngineDouble],
) -> None:
    home, _ = on_double
    assert await home.webrtc(offer="v=0 offer") == f"answer to v=0 offer from {DESK}"


async def test_a_guest_offers_only_to_what_it_may_see(on_double: tuple[Home, EngineDouble]) -> None:
    home, _ = on_double
    assert await home.webrtc(DESK, "guest") == f"answer to v=0 o from {DESK}"
    with pytest.raises(NotFound):
        await home.webrtc(DOOR, "guest")
    assert await home.webrtc(DOOR, "owner") == f"answer to v=0 o from {DOOR}"
    with pytest.raises(NotFound):
        await home.webrtc("notes.diary", "owner")


async def test_mse_relays_the_codecs_up_and_the_segments_down(
    on_double: tuple[Home, EngineDouble],
) -> None:
    home, engine = on_double
    response = await home.mse(codecs="avc1.640029,opus")
    assert response.status_code == 200
    assert response.headers["content-type"] == 'video/mp4; codecs="avc1.640029,opus"'
    assert response.content == b"".join(f"{DESK} {n}".encode() for n in range(3))
    await until(lambda: engine.closed == 1)


async def test_mse_refuses_with_the_http_status(on_double: tuple[Home, EngineDouble]) -> None:
    home, engine = on_double
    assert (await home.mse(DOOR, "guest")).status_code == 404
    assert (await home.mse(codecs="")).status_code == 400
    assert (await home.mse(codecs="avc1;rm -rf")).status_code == 400
    engine.failure = OperationFailed("the camera is busy")
    refused = await home.mse()
    assert refused.status_code == 502
    assert refused.json() == {"detail": f"{DESK}: the camera is busy"}


async def test_mjpeg_relays_the_engine_s_stream(home: Home) -> None:
    response = await home.get(f"live/{DESK}/mjpeg")
    assert response.status_code == 200
    assert response.headers["content-type"] == "multipart/x-mixed-replace; boundary=frame"
    assert response.headers["cache-control"] == "no-store"
    assert response.content == b"--frame\r\n" + JPEG
    [asked] = home.go2rtc.asked("/api/stream.mjpeg")
    assert asked.url.params["src"] == DESK + MJPEG


async def test_a_snapshot_lets_a_cold_camera_warm_up(home: Home) -> None:
    response = await home.snapshot()
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "no-store"
    assert response.content == JPEG
    assert len(home.go2rtc.asked("/api/stream.mp4")) == 1

    home.go2rtc.streams = dict(STREAMING)
    await until(lambda: home.live().streaming)
    await home.snapshot()
    # It streams already: no warm-up.
    assert len(home.go2rtc.asked("/api/stream.mp4")) == 1
