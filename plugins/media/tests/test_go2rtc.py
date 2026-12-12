import asyncio
import json
import shlex
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from fake_systemd import FakeSystemd
from hub_http import bearer, hub_app, served
from live_home import (
    CAMERA,
    CODECS,
    DESK,
    DESK_FEED,
    DOOR,
    JPEG,
    MP4,
    SEGMENTS,
    UNIT,
    Cams,
    Cinema,
    FakeGo2rtc,
    FakeMachine,
    FakeMseSocket,
    Home,
    go2rtc_at,
    mse_socket,
    running,
    until,
)
from shelter_core import OperationFailed
from shelter_media import Feed
from shelter_media_plugin import live, viewers
from shelter_media_plugin.go2rtc import HASH_ENV, NO_FFMPEG
from shelter_media_plugin.go2rtc_config import (
    MJPEG,
    Credentials,
    render_config,
    stream_sources,
)
from shelter_media_plugin.machine import (
    NVENC,
    V4L2M2M,
    X264,
    Network,
    choose_encoder,
    find_network,
)
from shelter_media_plugin.settings import MediaSettings


def argv_of(exec_source: str) -> list[str]:
    assert exec_source.startswith("exec:")
    return shlex.split(exec_source.removeprefix("exec:"))


# -- what go2rtc runs ------------------------------------------------------------------


def test_a_camera_is_decoded_on_the_cpu_and_encoded_4_2_0() -> None:
    out = stream_sources(DESK, Feed.device(CAMERA, audio="hw:CARD=WEBCAM"), NVENC)
    joined = " ".join(argv := argv_of(out[DESK]))
    assert "-f v4l2 -input_format mjpeg -video_size 1280x720 -framerate 30" in joined
    assert f"-i {CAMERA}" in joined
    assert "-f alsa -channels 1 -i hw:CARD=WEBCAM" in joined
    assert "-vf format=yuv420p -c:v h264_nvenc" in joined  # NVENC refuses 4:2:2
    assert "-c:a libopus" in joined and argv[-1] == "{output}"
    assert out[DESK + MJPEG] == f"ffmpeg:{DESK}#video=mjpeg"


def test_without_hardware_it_is_libx264_and_h264_cameras_are_copied() -> None:
    out = stream_sources("a.b", Feed.device("/dev/video0"), X264)
    assert "libx264" in out["a.b"] and "zerolatency" in out["a.b"]
    pi = stream_sources("a.b", Feed.device("/dev/video0"), V4L2M2M)
    assert "-vf format=yuv420p -c:v h264_v4l2m2m -g 30 -bf 0" in pi["a.b"]
    copied = stream_sources("a.b", Feed.device("/dev/video0", input="h264"), NVENC)
    assert "-c:v copy" in copied["a.b"] and "nvenc" not in copied["a.b"]


def test_a_url_is_taken_as_it_is_or_encoded() -> None:
    url = "rtsp://u:p@192.168.1.40/stream1"
    assert stream_sources("c.door", Feed.url(url), NVENC)["c.door"] == url
    encoded = argv_of(stream_sources("c.door", Feed.url(url, encode="h264"), X264)["c.door"])
    assert encoded[encoded.index("-i") - 2 : encoded.index("-i") + 2] == [
        "-rtsp_transport",
        "tcp",
        "-i",
        url,
    ]
    assert "libx264" in encoded and "libopus" in encoded


def test_a_sound_feed_is_aac_for_mse_and_opus_for_webrtc_with_no_mjpeg() -> None:
    out = stream_sources("pc.tv", Feed.sound("shelter_tv.monitor"), NVENC)
    assert set(out) == {"pc.tv"}
    joined = " ".join(argv := argv_of(out["pc.tv"]))
    assert "-f pulse -i shelter_tv.monitor" in joined
    assert "-map 0:a -map 0:a" in joined
    assert "-c:a:0 aac -b:a:0 256k" in joined
    assert "-c:a:1 libopus -b:a:1 192k" in joined
    assert "-ar 48000 -ac 2" in joined and argv[-1] == "{output}"


def test_only_webrtc_listens_beyond_this_machine() -> None:
    settings = MediaSettings(candidates=["1.2.3.4:9"])
    network = Network(("enp11s0", "tailscale0"), ("10.42.0.88", "100.125.132.11"))
    config = render_config(settings, Credentials("shelter", "pw"), network, {"a": "rtsp://x"})
    assert config["api"] == {"listen": "127.0.0.1:1984", "username": "shelter", "password": "pw"}
    assert config["rtsp"] == {"listen": "127.0.0.1:8554", "username": "shelter", "password": "pw"}
    assert config["webrtc"] == {
        "listen": ":8555",
        "candidates": ["10.42.0.88:8555", "100.125.132.11:8555", "1.2.3.4:9"],
        "ice_servers": [],  # no STUN: ICE connects at once on the LAN and the tailnet
        "filters": {"networks": ["udp4", "tcp4"], "interfaces": ["enp11s0", "tailscale0"]},
    }
    assert config["streams"] == {"a": "rtsp://x"}


# -- the machine -----------------------------------------------------------------------


async def test_the_first_hardware_encoder_that_works_else_libx264() -> None:
    machine = FakeMachine()
    assert await choose_encoder(machine) == X264  # a Pi 5: no hardware H.264 encoder
    machine.encoders.add(V4L2M2M)
    assert await choose_encoder(machine) == V4L2M2M  # a Pi 4
    machine.encoders.add(NVENC)
    assert await choose_encoder(machine) == NVENC
    assert await choose_encoder(machine, X264) == X264  # the settings' encoder overrides


async def test_webrtc_offers_the_lan_and_tailscale_or_the_interfaces_named() -> None:
    found = await find_network(FakeMachine())
    assert found == Network(("enp11s0", "tailscale0"), ("10.42.0.88", "100.125.132.11"))
    only = await find_network(FakeMachine(), ["tailscale0"])
    assert only == Network(("tailscale0",), ("100.125.132.11",))


# -- go2rtc ----------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(live, "DEBOUNCE", 0.02)
    monkeypatch.setattr(live, "POLL_EVERY", 0.02)
    monkeypatch.setattr(live, "RETRY_SYNC", 0.02)
    monkeypatch.setattr(viewers, "WARM_UP", 0.05)


@pytest.fixture
def machine() -> FakeMachine:
    return FakeMachine()


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


@pytest.fixture
def go2rtc(tmp_path: Path) -> FakeGo2rtc:
    return go2rtc_at(tmp_path)


@pytest.fixture
async def home(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> AsyncIterator[Home]:
    async with running(tmp_path, go2rtc, systemd, machine) as found:
        await found.hub.start("cams", "cams", Cams)
        await until(lambda: found.synced() == {DESK, DOOR})
        yield found


async def health(home: Home) -> tuple[str, str | None]:
    found = await home.hub.supervisor.health("media")
    return found.level, found.problem


async def test_go2rtc_runs_with_every_feed_in_its_config(home: Home) -> None:
    unit = home.systemd.units[UNIT]
    config_file = home.go2rtc.config_file
    assert unit.argv == ["/usr/bin/go2rtc", "-config", str(config_file)]
    assert HASH_ENV in unit.env
    assert config_file.stat().st_mode & 0o777 == 0o600  # it holds the credentials
    config = home.go2rtc.config()
    assert config["streams"] == {
        **stream_sources(DESK, DESK_FEED, X264),
        DOOR: "rtsp://door.lan/live",
        DOOR + MJPEG: f"ffmpeg:{DOOR}#video=mjpeg",
    }
    webrtc = config["webrtc"]
    assert isinstance(webrtc, dict)
    assert webrtc["candidates"] == ["10.42.0.88:8555", "100.125.132.11:8555"]
    assert await health(home) == ("ok", None)


async def test_go2rtc_starts_with_the_first_feed(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.start("films", "films", Cinema)
        await home.hub.until_status("media", "running")
        await asyncio.sleep(0.2)
        # No feed: go2rtc does not run, and the machine's encoders are not tried.
        assert UNIT not in systemd.units
        assert machine.commands == []

        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})


async def test_go2rtc_restarts_only_when_its_list_changes(home: Home) -> None:
    unit = home.systemd.units[UNIT]
    await home.hub.supervisor.set_enabled("cams", False)
    await until(lambda: home.synced() == set())
    assert home.systemd.units[UNIT] is not unit
    restarted = home.systemd.units[UNIT]

    await home.hub.supervisor.set_enabled("cams", True)
    await until(lambda: home.synced() == {DESK, DOOR})
    assert home.systemd.units[UNIT].env == unit.env
    assert home.systemd.units[UNIT] is not restarted


async def test_the_status_follows_go2rtc(home: Home) -> None:
    home.go2rtc.streams = {
        DESK: {
            "producers": [{"url": "exec:…", "medias": ["video, recvonly, H264",
                                                     "audio, recvonly, OPUS/48000/2"]}],
            "consumers": [{"id": 1}, {"id": 2}],  # a WebRTC viewer, and the MJPEG transcoder
        },
        DESK + MJPEG: {"producers": [{"url": "ffmpeg:x", "id": 1}], "consumers": [{}, {}]},
        DOOR: {"producers": [{"url": "rtsp://door.lan/live"}], "consumers": None},
    }  # fmt: skip
    assert (await home.snapshot()).content == JPEG  # someone asks: polling starts
    await until(lambda: home.live().streaming)
    assert home.live().model_dump() == {
        "streaming": True,
        "viewers": 3,
        "size": "1280x720",
        "codec": "h264",
        "audio": True,
        "error": None,
    }
    assert not home.live(DOOR).streaming

    home.go2rtc.streams = {}
    await until(lambda: not home.live().streaming)


async def test_viewers_reach_go2rtc(home: Home) -> None:
    assert await home.webrtc() == "v=0 a"
    [offer] = home.go2rtc.asked("/api/webrtc")
    assert offer.url.params["src"] == DESK
    mjpeg = await home.get(f"live/{DESK}/mjpeg")
    assert mjpeg.headers["content-type"].startswith("multipart/x-mixed-replace")
    assert mjpeg.content == b"--frame\r\n" + JPEG
    assert (await home.snapshot()).content == JPEG
    # A cold camera runs a while first, so its exposure settles.
    assert home.go2rtc.asked("/api/stream.mp4")


async def test_go2rtc_refusing_a_viewer_is_the_streams_error(home: Home) -> None:
    home.go2rtc.answer = httpx.Response(500, text="streams: exec: no such device")
    with pytest.raises(OperationFailed, match="no such device"):
        await home.webrtc()
    assert home.live().error == "streams: exec: no such device"

    home.go2rtc.frame = httpx.Response(500, text="streams: exec: no such device")
    response = await home.snapshot()
    assert response.status_code == 502
    assert home.live().error == "go2rtc gave no picture (500)"


async def test_go2rtc_giving_no_sdp_answer_is_the_streams_error(home: Home) -> None:
    home.go2rtc.answer = httpx.Response(200, json={"type": "answer"})
    with pytest.raises(OperationFailed, match="no SDP answer"):
        await home.webrtc()
    assert home.live().error == "go2rtc gave no SDP answer"


# -- MSE: go2rtc's socket as a GET body -------------------------------------------------


@asynccontextmanager
async def with_mse(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> AsyncGenerator[tuple[Home, FakeMseSocket]]:
    """A hub whose go2rtc API port is that of an MSE socket double."""
    async with (
        mse_socket(go2rtc) as (socket, port),
        running(tmp_path, go2rtc, systemd, machine, {"api_port": port}) as home,
    ):
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})
        yield home, socket


async def test_mse_relays_go2rtcs_socket(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        response = await home.mse(codecs="avc1.640029,mp4a.40.2")
        assert response.status_code == 200
        assert response.content == b"".join(SEGMENTS)
        assert socket.paths == [f"/api/ws?src={DESK}"]
        # GET only: the codecs come in the query string, the type go2rtc chose goes out as
        # the body's type.
        assert socket.codecs == ["avc1.640029,mp4a.40.2"]
        assert response.headers["content-type"] == MP4
        assert response.headers["cache-control"] == "no-store"
        await until(lambda: socket.ended == 1)


async def test_mse_waits_for_go2rtcs_type_within_a_bound(
    tmp_path: Path,
    go2rtc: FakeGo2rtc,
    systemd: FakeSystemd,
    machine: FakeMachine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(viewers, "OPEN_TIMEOUT", 0.2)
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        socket.first = None
        socket.then = []
        assert (await home.mse()).status_code == 504
        assert home.live().error == "the engine did not answer"
        await until(lambda: socket.ended == 1)


async def test_mse_that_go2rtc_refuses_is_the_streams_error(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        socket.first = json.dumps({"type": "error", "value": "codecs not matched"})
        socket.then = []
        response = await home.mse()
        assert response.status_code == 502
        assert home.live().error == "codecs not matched"


async def test_mse_failing_mid_stream_ends_the_body_and_is_the_streams_error(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        socket.then = [SEGMENTS[0], json.dumps({"type": "error", "value": "exec: EOF"})]
        response = await home.mse()
        # The body has begun with a 200: what broke it off reaches the viewer through the
        # source's state, not the response, as a WebSocket's close reason did.
        assert response.status_code == 200
        assert response.content == SEGMENTS[0]
        await until(lambda: home.live().error == "exec: EOF")


async def test_mse_that_go2rtc_drops_mid_stream_is_the_streams_error(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        socket.then = [SEGMENTS[0]]
        socket.drop = True
        response = await home.mse()
        assert response.status_code == 200
        assert response.content == SEGMENTS[0]
        await until(lambda: home.live().error == "go2rtc dropped the stream")


async def test_mse_closes_go2rtcs_socket_when_the_viewer_goes(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with with_mse(tmp_path, go2rtc, systemd, machine) as (home, socket):
        socket.hold = True
        owner = await bearer(home.hub)
        async with (
            served(hub_app(home.hub)) as base,
            httpx.AsyncClient(base_url=base) as http,
            http.stream(
                "GET", f"/c/media/live/{DESK}/mse?codecs={CODECS}", headers=owner
            ) as response,
        ):
            # Over HTTP/1.1 the body holds its connection, one of a browser's six per host,
            # for as long as it is read.
            assert response.http_version == "HTTP/1.1"
            async for _ in response.aiter_raw():
                break
            assert socket.ended == 0
        await until(lambda: socket.ended == 1)


async def test_its_credentials_survive_a_hub_restart(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.synced() == {DESK, DOOR})
        first = go2rtc.config()["api"]
        unit = systemd.units[UNIT]

    restart = len(systemd.commands)
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.until_status("cams", "running")
        await until(lambda: ensured(systemd, restart))
        assert (await home.snapshot()).content == JPEG
        assert go2rtc.config()["api"] == first
        # The same feeds: the unit started before the restart is adopted, viewers stay.
        assert systemd.units[UNIT] is unit
        assert not [c for c in systemd.commands[restart:] if c[0] == "systemd-run"]


def ensured(systemd: FakeSystemd, since: int) -> bool:
    """The hub has looked at go2rtc's unit to ensure it, after command `since`."""
    return any(c[:4] == ["systemctl", "--user", "show", UNIT] for c in systemd.commands[since:])


async def test_a_missing_program_is_every_streams_error(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    machine.programs.discard("ffmpeg")
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.start("cams", "cams", Cams)
        await until(lambda: home.told() is not None and home.live().error == NO_FFMPEG)
        assert await health(home) == ("degraded", NO_FFMPEG)
        assert (await home.snapshot()).status_code == 503
        assert UNIT not in systemd.units

    machine.programs = {"ffmpeg"}
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.supervisor.change("media", {"go2rtc": "/opt/go2rtc"})
        await until(
            lambda: (
                home.told() is not None
                and (home.live().error or "").startswith("go2rtc is not installed")
            )
        )
        assert "(looked for /opt/go2rtc)" in (home.live().error or "")


async def test_a_unit_this_hub_did_not_start_is_left_alone(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    systemd.add(UNIT, "go2rtc of another hub")
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.start("cams", "cams", Cams)
        async with asyncio.timeout(5.0):
            while (found := await health(home))[0] != "degraded":  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        problem = found[1]
        assert problem is not None and problem.startswith("go2rtc did not take the streams")
        assert "this hub did not start it" in problem
        await until(lambda: home.told() is not None and home.live().error == problem)
        assert systemd.units[UNIT].description == "go2rtc of another hub"

        # The other hub's go2rtc goes: the next sync starts this hub's, and the error clears.
        del systemd.units[UNIT]
        await until(lambda: home.synced() == {DESK, DOOR})
        await until(lambda: home.live().error is None)
        assert await health(home) == ("ok", None)
