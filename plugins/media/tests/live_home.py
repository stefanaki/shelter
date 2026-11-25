"""A hub with the media connection and cameras, for the live picture tests. go2rtc's API is an
`httpx.MockTransport` double, its process runs under a fake user manager, and the machine's
commands (`ip`, ffmpeg's encoder test) are a double too."""

import asyncio
import base64
import dataclasses
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import pytest
from fake_systemd import FakeSystemd
from hub_http import bearer, http_client, hub_app
from pydantic import JsonValue
from shelter.processes import SystemdRunner
from shelter_core import (
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    Entity,
    Plugin,
    Role,
    Settings,
    State,
)
from shelter_media import (
    Cursor,
    Feed,
    ItemId,
    Library,
    LibraryState,
    MediaPage,
    MediaSort,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    StreamSource,
    StreamStatus,
)
from shelter_media_plugin import PLUGIN, live
from shelter_media_plugin.connection import Media
from shelter_media_plugin.engine import Engine, EngineStatus, MjpegStream
from shelter_media_plugin.go2rtc_config import MJPEG
from shelter_media_plugin.settings import MediaSettings
from supervision import Kernel, supervising

WAIT = 5.0
DESK = "cams.desk"
DOOR = "cams.door"
UNIT = "shelter-media-go2rtc.service"
JPEG = b"\xff\xd8 a picture"
CAMERA = "/dev/v4l/by-id/usb-Logitech_C270-video-index0"
DESK_FEED = Feed.device(CAMERA, audio="hw:CARD=WEBCAM")
DOOR_FEED = Feed.url("rtsp://door.lan/live")
LINKS: JsonValue = [
    {"ifname": "lo", "addr_info": [{"family": "inet", "local": "127.0.0.1"}]},
    {"ifname": "enp11s0", "addr_info": [{"family": "inet", "local": "10.42.0.88"}]},
    {"ifname": "docker0", "addr_info": [{"family": "inet", "local": "172.17.0.1"}]},
    {"ifname": "tailscale0", "addr_info": [{"family": "inet", "local": "100.125.132.11"}]},
]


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


@dataclass
class FakeGo2rtc:
    """go2rtc's HTTP API. It reads its credentials from the config file the media plugin
    wrote."""

    config_file: Path
    streams: dict[str, JsonValue] = field(default_factory=dict[str, JsonValue])
    frame: httpx.Response = field(default_factory=lambda: httpx.Response(200, content=JPEG))
    calls: list[httpx.Request] = field(default_factory=list[httpx.Request])
    endless: bool = False  # the MJPEG body goes on until it is closed
    mjpeg_closed: int = 0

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
            case "/api/frame.jpeg" if src in (DESK, DOOR):
                return self.frame
            case "/api/stream.mp4":
                return httpx.Response(200, content=b"mp4")
            case "/api/stream.mjpeg" if src in (DESK + MJPEG, DOOR + MJPEG):
                headers = {"content-type": "multipart/x-mixed-replace; boundary=frame"}
                return httpx.Response(200, headers=headers, stream=_Frames(self))
            case _:
                return httpx.Response(404)

    def asked(self, path: str) -> list[httpx.Request]:
        return [r for r in self.calls if r.url.path == path]


class _Frames(httpx.AsyncByteStream):
    def __init__(self, go2rtc: FakeGo2rtc) -> None:
        self._go2rtc = go2rtc

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield b"--frame\r\n" + JPEG
        while self._go2rtc.endless:
            await asyncio.sleep(0.01)
            yield b"--frame\r\n" + JPEG

    async def aclose(self) -> None:
        self._go2rtc.mjpeg_closed += 1


class CameraState(State):
    live: StreamStatus | None = None


class Camera(StreamSource[CameraState], package="cams", type_name="camera"):
    """A stream source that gives a feed, and keeps what the media plugin tells it."""

    def __init__(self, local_id: str, *, name: str, feed: Feed, guests: bool = False) -> None:
        super().__init__(local_id, name=name, guests=guests)
        self.feed = feed
        self.refusal: str | None = None

    async def stream(self, request: StreamRequest) -> Stream:
        if self.refusal is not None:
            raise ConnectionUnavailable(self.refusal)
        return self.feed

    async def streaming(self, status: StreamStatus) -> None:
        self.update(live=status)


class Cams(Connection[Settings]):
    broken = False  # its start fails

    async def start(self) -> None:
        if Cams.broken:
            raise ConnectionUnavailable("the cameras are unreachable")
        self.add(Camera("desk", name="Desk", feed=DESK_FEED, guests=True)).state = CameraState()
        self.add(Camera("door", name="Door", feed=DOOR_FEED)).state = CameraState()

    def camera(self, local_id: str) -> Camera:
        found = self.entities[local_id]
        assert isinstance(found, Camera)
        return found


class Films(Library[LibraryState], package="films", type_name="library"):
    """A library: it has no picture of its own, so the media plugin never asks it, even
    though this one would give a feed."""

    asked = 0

    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=self.id, items=())

    async def search(
        self, query: SearchText, cursor: Cursor | None = None, kinds: SearchKinds | None = None
    ) -> MediaPage:
        return MediaPage(source=self.id, items=())

    async def stream(self, request: StreamRequest) -> Stream:
        Films.asked += 1
        return Feed.url("rtsp://films.lan/none")


class Cinema(Connection[Settings]):
    async def start(self) -> None:
        self.add(Films("shared", name="Shared", guests=True)).state = LibraryState()


class Note(Entity[State], package="notes"):
    pass


class Notes(Connection[Settings]):
    async def start(self) -> None:
        self.add(Note("diary", name="Diary", guests=True)).state = State()


CAMS = Plugin("cams", "Cameras", Cams, types=[Camera])
CINEMA = Plugin("films", "Films", Cinema, types=[Films])
NOTES = Plugin("notes", "Notes", Notes, types=[Note])


def media_on(machine: FakeMachine, engine: Engine | None = None) -> Plugin:
    """The media plugin, with `machine`'s commands in place of the real ones, and `engine`
    in place of go2rtc if given."""

    class OnMachine(Media):
        def __init__(self, host: ConnectionHost[MediaSettings]) -> None:
            super().__init__(host, machine, engine)

    return dataclasses.replace(PLUGIN, connection=OnMachine)


@dataclass(frozen=True, slots=True)
class Home:
    kernel: Kernel
    http: httpx.AsyncClient
    go2rtc: FakeGo2rtc
    systemd: FakeSystemd
    machine: FakeMachine

    async def get(self, path: str, role: Role = "owner") -> httpx.Response:
        return await self.http.get(f"/c/media/{path}", headers=await bearer(self.kernel, role))

    async def snapshot(self, source: str = DESK, role: Role = "owner") -> httpx.Response:
        return await self.get(f"live/{source}/snapshot.jpg", role)

    def cams(self) -> Cams:
        return self.kernel.running("cams", Cams)

    def told(self, source: str = DESK) -> StreamStatus | None:
        """What the media plugin told the camera last."""
        cams = self.kernel.supervisor.running("cams")
        if not isinstance(cams, Cams):
            return None
        return cams.camera(source.removeprefix("cams.")).state.live

    def live(self, source: str = DESK) -> StreamStatus:
        told = self.told(source)
        assert told is not None, f"{source} was told nothing"
        return told

    def synced(self) -> set[str]:
        """The feeds go2rtc's running config serves."""
        if UNIT not in self.systemd.units:
            return set()
        streams = self.go2rtc.config()["streams"]
        assert isinstance(streams, dict)
        return {name for name in streams if "@" not in name}


@asynccontextmanager
async def running(
    tmp_path: Path,
    go2rtc: FakeGo2rtc,
    systemd: FakeSystemd,
    machine: FakeMachine,
    settings: Mapping[str, JsonValue] | None = None,
    plugins: Sequence[Plugin] = (),
    engine: Engine | None = None,
) -> AsyncGenerator[Home]:
    """A hub with the media connection `media` and the plugins of cameras, films, notes and
    `plugins`; no other connection is added yet."""
    async with (
        supervising(
            tmp_path,
            [media_on(machine, engine), CAMS, CINEMA, NOTES, *plugins],
            runner=SystemdRunner(systemd, hub="0123abcd"),
            transport=httpx.MockTransport(go2rtc),
        ) as kernel,
        http_client(hub_app(kernel)) as http,
    ):
        if "media" not in kernel.supervisor.plugins():
            await kernel.supervisor.add("media", dict(settings or {}), connection="media")
        yield Home(kernel, http, go2rtc, systemd, machine)


def go2rtc_at(tmp_path: Path) -> FakeGo2rtc:
    return FakeGo2rtc(tmp_path / "run" / "processes" / "media" / "go2rtc.json")


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not condition():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def quick_live(monkeypatch: pytest.MonkeyPatch) -> None:
    """The media connection's waits, short enough for a test."""
    monkeypatch.setattr(live, "DEBOUNCE", 0.05)
    monkeypatch.setattr(live, "POLL_EVERY", 0.02)
    monkeypatch.setattr(live, "WARM_UP", 0.0)


class RecordingEngine:
    """go2rtc's place, for another plugin's sources: it records each list of feeds, serves
    `JPEG` for each, and says who watches what `watching` set."""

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

    async def mjpeg(self, name: str) -> MjpegStream:
        async def frames() -> AsyncIterator[bytes]:
            yield b"--frame\r\n" + JPEG

        async def close() -> None:
            pass

        return MjpegStream(frames(), "multipart/x-mixed-replace; boundary=frame", close)

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        return JPEG
