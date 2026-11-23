"""The streams plugin (§6.2) in a real hub: go2rtc's API is an `httpx.MockTransport` double
(its MSE socket a WebSocket server on loopback), its process runs under a fake user
manager, and the machine's commands (`ip`, ffmpeg's encoder test) are a double too."""

import asyncio
import base64
import json
import shlex
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import pytest
from fake_systemd import FakeSystemd
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter.processes import SystemdRunner
from shelter.streams import PLUGIN, connection
from shelter.streams.config import MJPEG, Credentials, render_config, stream_sources
from shelter.streams.connection import NO_FFMPEG
from shelter.streams.go2rtc import HASH_ENV
from shelter.streams.machine import (
    NVENC,
    V4L2M2M,
    X264,
    Network,
    choose_encoder,
    find_network,
)
from shelter.streams.settings import StreamsSettings
from shelter.video import VideoRegistry, registry
from shelter.wire import ConnectionAdminOut
from shelter_core import Connection, OperationFailed, Plugin, Settings
from shelter_core.video import Source, Video
from websockets.asyncio.server import ServerConnection, serve

WAIT = 5.0
OWNER = Caller("owner", "test")
DESK = "cams.desk"
DOOR = "cams.door"
UNIT = "shelter-streams-go2rtc.service"
JPEG = b"\xff\xd8 a picture"
CAMERA = "/dev/v4l/by-id/usb-Logitech_C270-video-index0"
LINKS: JsonValue = [
    {"ifname": "lo", "addr_info": [{"family": "inet", "local": "127.0.0.1"}]},
    {"ifname": "enp11s0", "addr_info": [{"family": "inet", "local": "10.42.0.88"}]},
    {"ifname": "docker0", "addr_info": [{"family": "inet", "local": "172.17.0.1"}]},
    {"ifname": "tailscale0", "addr_info": [{"family": "inet", "local": "100.125.132.11"}]},
]


def argv_of(exec_source: str) -> list[str]:
    assert exec_source.startswith("exec:")
    return shlex.split(exec_source.removeprefix("exec:"))


# -- what go2rtc runs ------------------------------------------------------------------


def test_a_camera_is_decoded_on_the_cpu_and_encoded_4_2_0(tmp_path: Path) -> None:
    out = stream_sources(DESK, Source.device(CAMERA, audio="hw:CARD=WEBCAM"), NVENC, tmp_path)
    joined = " ".join(argv := argv_of(out[DESK]))
    assert "-f v4l2 -input_format mjpeg -video_size 1280x720 -framerate 30" in joined
    assert f"-i {CAMERA}" in joined
    assert "-f alsa -channels 1 -i hw:CARD=WEBCAM" in joined
    assert "-vf format=yuv420p -c:v h264_nvenc" in joined  # NVENC refuses 4:2:2
    assert "-c:a libopus" in joined and argv[-1] == "{output}"
    assert out[DESK + MJPEG] == f"ffmpeg:{DESK}#video=mjpeg"


def test_without_hardware_it_is_libx264_and_h264_cameras_are_copied(tmp_path: Path) -> None:
    out = stream_sources("a.b", Source.device("/dev/video0"), X264, tmp_path)
    assert "libx264" in out["a.b"] and "zerolatency" in out["a.b"]
    pi = stream_sources("a.b", Source.device("/dev/video0"), V4L2M2M, tmp_path)
    assert "-vf format=yuv420p -c:v h264_v4l2m2m -g 30 -bf 0" in pi["a.b"]
    copied = stream_sources("a.b", Source.device("/dev/video0", input="h264"), NVENC, tmp_path)
    assert "-c:v copy" in copied["a.b"] and "nvenc" not in copied["a.b"]


def test_urls_programs_and_frames(tmp_path: Path) -> None:
    url = "rtsp://u:p@192.168.1.40/stream1"
    assert stream_sources("c.door", Source.url(url), NVENC, tmp_path)["c.door"] == url
    program = Source.program(["/usr/bin/python3", "-m", "x", "--path", "/a b/c"])
    out = stream_sources("s.screen", program, NVENC, tmp_path)["s.screen"]
    assert argv_of(out) == ["/usr/bin/python3", "-m", "x", "--path", "/a b/c"]
    encoded = stream_sources("s.screen", Source.program(["cat"], encode="h264"), X264, tmp_path)
    assert encoded["s.screen"] == "ffmpeg:s.screen@raw#video=h264"
    frames = stream_sources("f.x", Source.frames(["/p/1.jpg"], fps=5), X264, tmp_path)
    assert "/p/1.jpg" in (tmp_path / "f.x.txt").read_text()
    assert "-stream_loop -1" in frames["f.x"]


def test_only_webrtc_listens_beyond_this_machine() -> None:
    settings = StreamsSettings(candidates=["1.2.3.4:9"])
    network = Network(("enp11s0", "tailscale0"), ("10.42.0.88", "100.125.132.11"))
    config = render_config(settings, credentials("pw"), network, {"a": "rtsp://x"})
    assert config["api"] == {"listen": "127.0.0.1:1984", "username": "shelter", "password": "pw"}
    assert config["rtsp"] == {"listen": "127.0.0.1:8554", "username": "shelter", "password": "pw"}
    assert config["webrtc"] == {
        "listen": ":8555",
        "candidates": ["10.42.0.88:8555", "100.125.132.11:8555", "1.2.3.4:9"],
        "ice_servers": [],  # no STUN: ICE connects at once on the LAN and the tailnet
        "filters": {"networks": ["udp4", "tcp4"], "interfaces": ["enp11s0", "tailscale0"]},
    }
    assert config["streams"] == {"a": "rtsp://x"}


def credentials(password: str) -> Credentials:
    return Credentials("shelter", password)


# -- the machine -----------------------------------------------------------------------


@dataclass
class FakeMachine:
    programs: set[str] = field(default_factory=lambda: {"ffmpeg", "go2rtc"})
    encoders: set[str] = field(default_factory=set[str])  # those whose test encode works
    commands: list[list[str]] = field(default_factory=list[list[str]])

    def which(self, program: str) -> Path | None:
        return Path("/usr/bin") / program if program in self.programs else None

    async def run(self, argv: Sequence[str]) -> tuple[int, bytes]:
        self.commands.append(list(argv))
        if argv[0] == "ip":
            return 0, json.dumps(LINKS).encode()
        encoder = argv[argv.index("-c:v") + 1]
        return (0 if encoder in self.encoders else 1), b""


async def test_the_first_hardware_encoder_that_works_else_libx264() -> None:
    machine = FakeMachine()
    assert await choose_encoder(machine) == X264  # a Pi 5: no hardware H.264 encoder
    machine.encoders.add(V4L2M2M)
    assert await choose_encoder(machine) == V4L2M2M  # a Pi 4
    machine.encoders.add(NVENC)
    assert await choose_encoder(machine) == NVENC
    assert await choose_encoder(machine, X264) == X264  # [streams] encoder overrides


async def test_webrtc_offers_the_lan_and_tailscale_or_the_interfaces_named() -> None:
    found = await find_network(FakeMachine())
    assert found == Network(("enp11s0", "tailscale0"), ("10.42.0.88", "100.125.132.11"))
    only = await find_network(FakeMachine(), ["tailscale0"])
    assert only == Network(("tailscale0",), ("100.125.132.11",))


# -- go2rtc ----------------------------------------------------------------------------


@dataclass
class FakeGo2rtc:
    """go2rtc's HTTP API. It reads its credentials from the config file the hub wrote."""

    config_file: Path
    streams: dict[str, JsonValue] = field(default_factory=dict[str, JsonValue])
    answer: httpx.Response = field(
        default_factory=lambda: httpx.Response(200, json={"type": "answer", "sdp": "v=0 a"})
    )
    calls: list[httpx.Request] = field(default_factory=list[httpx.Request])

    def config(self) -> dict[str, JsonValue]:
        return json.loads(self.config_file.read_text())

    def authorized(self, header: str) -> bool:
        api = self.config()["api"]
        assert isinstance(api, dict)
        token = base64.b64encode(f"{api['username']}:{api['password']}".encode()).decode()
        return header == f"Basic {token}"

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        assert request.url.host == "127.0.0.1"
        if not self.authorized(request.headers.get("authorization", "")):
            return httpx.Response(401)
        src = request.url.params.get("src")
        match request.url.path:
            case "/api/streams":
                return httpx.Response(200, json=self.streams)
            case "/api/webrtc":
                assert json.loads(request.content) == {"type": "offer", "sdp": "v=0 o"}
                return self.answer
            case "/api/frame.jpeg" if src == DESK:
                return httpx.Response(200, content=JPEG)
            case "/api/stream.mp4":
                return httpx.Response(200, content=b"mp4")
            case "/api/stream.mjpeg" if src == DESK + MJPEG:
                headers = {"content-type": "multipart/x-mixed-replace; boundary=frame"}
                return httpx.Response(200, headers=headers, content=b"--frame\r\n" + JPEG)
            case _:
                return httpx.Response(404)


class NoSettings(Settings):
    pass


class Cams(Connection[NoSettings]):
    async def start(self) -> None:
        self.streams.publish("desk", "Desk", Source.device(CAMERA, audio="hw:CARD=WEBCAM"))
        self.streams.publish("door", "Door", Source.url("rtsp://door.lan/live"))


CAMS = Plugin("cams", "Cameras", Cams)


class Stills(Connection[NoSettings]):
    async def start(self) -> None:
        self.streams.publish("loop", "Loop", Source.frames(["/pictures/1.jpg"]))


STILLS = Plugin("stills", "Stills", Stills)


@dataclass
class Home:
    hub: Hub
    go2rtc: FakeGo2rtc
    systemd: FakeSystemd
    machine: FakeMachine


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(VideoRegistry, "debounce", 0.02)
    monkeypatch.setattr(VideoRegistry, "poll_every", 0.02)
    monkeypatch.setattr(registry, "RETRY_SYNC", 0.02)


@pytest.fixture
def machine(monkeypatch: pytest.MonkeyPatch) -> FakeMachine:
    fake = FakeMachine()
    # The kernel builds a connection as `Connection(scope, settings)`: no seam to pass it in.
    monkeypatch.setattr(connection, "LocalMachine", lambda: fake)
    return fake


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


@pytest.fixture
def go2rtc(tmp_path: Path) -> FakeGo2rtc:
    return FakeGo2rtc(tmp_path / "run" / "processes" / "streams" / "go2rtc.json")


@asynccontextmanager
async def running(
    tmp_path: Path, api: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine, **more: JsonValue
) -> AsyncGenerator[Home]:
    hub = Hub(
        config=Config(plugins={"streams": more}),
        paths=Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run"),
        plugins=[PLUGIN, CAMS, STILLS],
        transport=httpx.MockTransport(api),
        processes=SystemdRunner(systemd, hub="0123abcd"),
    )
    async with hub.running():
        yield Home(hub, api, systemd, machine)


@pytest.fixture
async def home(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> AsyncIterator[Home]:
    async with running(tmp_path, go2rtc, systemd, machine) as found:
        await found.hub.connections.add("cams", {})
        await until(lambda: synced(found) == {DESK, DOOR})
        yield found


def synced(home: Home) -> set[str]:
    """The entities go2rtc's running config serves."""
    if UNIT not in home.systemd.units:
        return set()
    streams = home.go2rtc.config()["streams"]
    assert isinstance(streams, dict)
    return {name for name in streams if "@" not in name}


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not condition():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def video(home: Home, entity_id: str = DESK) -> Video:
    state = home.hub.state.get(entity_id)
    assert state is not None and isinstance(state.value, Video)
    return state.value


def error(home: Home, entity_id: str = DESK) -> str:
    state = home.hub.state.get(entity_id)
    return state.value.error or "" if state is not None and isinstance(state.value, Video) else ""


async def health(home: Home) -> tuple[str, str | None]:
    found = await home.hub.operations.run("connections.get", {"id": "streams"}, OWNER)
    assert isinstance(found, ConnectionAdminOut)
    return found.health.level, found.health.problem


async def test_go2rtc_runs_with_every_published_stream_in_its_config(home: Home) -> None:
    unit = home.systemd.units[UNIT]
    config_file = home.go2rtc.config_file
    assert unit.argv == ["/usr/bin/go2rtc", "-config", str(config_file)]
    assert HASH_ENV in unit.env
    assert config_file.stat().st_mode & 0o777 == 0o600  # it holds the credentials
    config = home.go2rtc.config()
    assert config["streams"] == {
        **stream_sources(DESK, Source.device(CAMERA, audio="hw:CARD=WEBCAM"), X264, Path()),
        DOOR: "rtsp://door.lan/live",
        DOOR + MJPEG: f"ffmpeg:{DOOR}#video=mjpeg",
    }
    webrtc = config["webrtc"]
    assert isinstance(webrtc, dict)
    assert webrtc["candidates"] == ["10.42.0.88:8555", "100.125.132.11:8555"]
    assert await health(home) == ("ok", None)


async def test_go2rtc_restarts_only_when_its_list_changes(home: Home) -> None:
    unit = home.systemd.units[UNIT]
    await home.hub.connections.set_enabled("cams", False)
    await until(lambda: synced(home) == set())
    assert home.systemd.units[UNIT] is not unit
    restarted = home.systemd.units[UNIT]

    await home.hub.connections.set_enabled("cams", True)
    await until(lambda: synced(home) == {DESK, DOOR})
    assert home.systemd.units[UNIT].env == unit.env
    assert home.systemd.units[UNIT] is not restarted


async def test_the_video_state_follows_go2rtc(home: Home) -> None:
    home.go2rtc.streams = {
        DESK: {
            "producers": [{"url": "exec:…", "medias": ["video, recvonly, H264",
                                                     "audio, recvonly, OPUS/48000/2"]}],
            "consumers": [{"id": 1}, {"id": 2}],  # a WebRTC viewer, and the MJPEG transcoder
        },
        DESK + MJPEG: {"producers": [{"url": "ffmpeg:x", "id": 1}], "consumers": [{}, {}]},
        DOOR: {"producers": [{"url": "rtsp://door.lan/live"}], "consumers": None},
    }  # fmt: skip
    assert await home.hub.video.snapshot(DESK, "owner") == JPEG  # someone asks: polling starts
    await until(lambda: video(home).streaming)
    assert video(home) == Video(
        streaming=True, viewers=3, size="1280x720", codec="h264", audio=True
    )
    assert not video(home, DOOR).streaming

    home.go2rtc.streams = {}
    await until(lambda: not video(home).streaming)


async def test_viewers_reach_go2rtc(home: Home) -> None:
    assert await home.hub.video.webrtc(DESK, "owner", "v=0 o") == "v=0 a"
    stream = await home.hub.video.mjpeg(DESK, "owner")
    assert stream.content_type.startswith("multipart/x-mixed-replace")
    assert b"".join([chunk async for chunk in stream.chunks]) == b"--frame\r\n" + JPEG
    assert await home.hub.video.snapshot(DESK, "owner") == JPEG
    # A cold camera runs a while first, so its exposure settles.
    assert any(r.url.path == "/api/stream.mp4" for r in home.go2rtc.calls)


async def test_go2rtc_refusing_a_viewer_is_the_streams_error(home: Home) -> None:
    home.go2rtc.answer = httpx.Response(500, text="streams: exec: no such device")
    with pytest.raises(OperationFailed, match="no such device"):
        await home.hub.video.webrtc(DESK, "owner", "v=0 o")
    assert video(home).error == "streams: exec: no such device"


async def test_mse_relays_go2rtcs_socket(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async def echo(ws: ServerConnection) -> None:
        assert ws.request is not None
        assert ws.request.path == f"/api/ws?src={DESK}"
        if not go2rtc.authorized(ws.request.headers.get("Authorization", "")):
            await ws.close(4401)
            return
        async for message in ws:
            await ws.send(message)

    async with serve(echo, "127.0.0.1", 0) as server:
        port = next(iter(server.sockets)).getsockname()[1]
        async with running(tmp_path, go2rtc, systemd, machine, api_port=port) as home:
            await home.hub.connections.add("cams", {})
            await until(lambda: synced(home) == {DESK, DOOR})
            async with home.hub.video.mse(DESK, "owner") as socket:
                await socket.send('{"type":"mse"}')
                async for message in socket:
                    assert message == '{"type":"mse"}'
                    break


async def test_its_credentials_survive_a_hub_restart(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.connections.add("cams", {})
        await until(lambda: synced(home) == {DESK, DOOR})
        first = go2rtc.config()["api"]
        unit = systemd.units[UNIT]

    restart = len(systemd.commands)
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await until(lambda: ensured(systemd, restart))
        assert await home.hub.video.snapshot(DESK, "owner") == JPEG
        assert go2rtc.config()["api"] == first
        # The same streams: the unit started before the restart is adopted, viewers stay.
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
        await home.hub.connections.add("cams", {})
        await until(lambda: error(home) == NO_FFMPEG)
        assert await health(home) == ("degraded", NO_FFMPEG)
        assert UNIT not in systemd.units

    machine.programs = {"ffmpeg"}
    async with running(tmp_path, go2rtc, systemd, machine, go2rtc="/opt/go2rtc") as home:
        await until(lambda: error(home).startswith("go2rtc is not installed"))
        assert "(looked for /opt/go2rtc)" in error(home)


async def test_a_unit_this_hub_did_not_start_is_left_alone(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    systemd.add(UNIT, "go2rtc of another hub")
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.connections.add("cams", {})
        async with asyncio.timeout(WAIT):
            while (found := await health(home))[0] != "degraded":  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        problem = found[1]
        assert problem is not None and problem.startswith("go2rtc did not take the streams")
        assert "this hub did not start it" in problem
        assert error(home) == problem
        assert systemd.units[UNIT].description == "go2rtc of another hub"

        # The other hub's go2rtc goes: the next sync starts this hub's, and the error clears.
        del systemd.units[UNIT]
        await until(lambda: synced(home) == {DESK, DOOR})
        await until(lambda: error(home) == "")
        assert await health(home) == ("ok", None)


async def test_a_frames_source_that_goes_takes_its_list(
    tmp_path: Path, go2rtc: FakeGo2rtc, systemd: FakeSystemd, machine: FakeMachine
) -> None:
    listing = go2rtc.config_file.parent / "stills.loop.txt"
    async with running(tmp_path, go2rtc, systemd, machine) as home:
        await home.hub.connections.add("stills", {})
        await until(listing.exists)
        await home.hub.connections.set_enabled("stills", False)
        await until(lambda: not listing.exists())
