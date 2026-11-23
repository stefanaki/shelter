"""The webcam plugin in a real hub, against a double of the machine at its I/O edge: a
`/dev`, `/sys` and `/proc` tree of its own and an `ffmpeg` that only lists formats. An engine
double stands in for the streams plugin and records the sources it is asked to serve."""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

import pytest
import shelter_webcam
from live import NOTES, WAIT, Running, result, serve, synced
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.discovery import installed
from shelter.video import VideoRegistry
from shelter.wire import SuggestionOut
from shelter_core import Connection, Plugin, Settings
from shelter_core.video import Duplex, MjpegStream, Source, StreamStatus, Video
from shelter_webcam import PLUGIN
from shelter_webcam.devices import Machine, best_input, parse_formats

OWNER = Caller("owner", "phone")
PORT = "pci-0000:00:14.0-usb-0:5.2:1.0"
CAMERA = "webcam.camera"
LISTING = """\
[video4linux2,v4l2 @ 0x55d0] Compressed:       mjpeg :          Motion-JPEG : 1280x720 1280x960
[video4linux2,v4l2 @ 0x55d0] Raw       :     yuyv422 :           YUYV 4:2:2 : 640x480
/dev/video0: Immediate exit requested
"""


@dataclass
class Desk:
    """A C270 on USB port 5.2, with its microphone as ALSA card 2."""

    machine: Machine
    node: Path
    link: Path
    listing: Path  # what its ffmpeg prints

    def unplug(self) -> None:
        self.node.unlink()

    def plug(self) -> None:
        self.node.touch()


def desk_machine(root: Path, *, microphone: bool = True) -> Desk:
    dev, by_path = root / "dev", root / "dev/v4l/by-path"
    sys_v4l, proc_asound = root / "sys/class/video4linux", root / "proc/asound"
    by_path.mkdir(parents=True)
    node = dev / "video0"
    node.touch()
    link = by_path / f"{PORT}-video-index0"
    link.symlink_to(node)
    (by_path / f"{PORT.replace('usb-', 'usbv2-')}-video-index0").symlink_to(node)
    usb = root / "sys/devices/usb1/1-5.2"
    (usb / "1-5.2:1.0").mkdir(parents=True)
    (sys_v4l / "video0").mkdir(parents=True)
    (sys_v4l / "video0/name").write_text("C270 HD WEBCAM\n")
    (sys_v4l / "video0/device").symlink_to(usb / "1-5.2:1.0")
    if microphone:
        (usb / "1-5.2:1.2/sound/card2").mkdir(parents=True)
        (proc_asound / "card2").mkdir(parents=True)
        (proc_asound / "card2/id").write_text("WEBCAM\n")
        (proc_asound / "card2/stream0").write_text(
            "Playback:\n  Channels: 2\nCapture:\n  Status: Stop\n  Channels: 1\n"
        )
    ffmpeg = root / "ffmpeg"
    listing = root / "listing.txt"
    listing.write_text(LISTING)
    ffmpeg.write_text(f'#!/bin/sh\ncat "{listing}" >&2\nexit 1\n')
    ffmpeg.chmod(0o755)
    return Desk(Machine(by_path, sys_v4l, proc_asound, str(ffmpeg)), node, link, listing)


class EngineDouble:
    def __init__(self) -> None:
        self.synced: list[dict[str, Source]] = []

    @property
    def problem(self) -> str | None:
        return None

    async def sync(self, streams: Mapping[str, Source]) -> None:
        self.synced.append(dict(streams))

    async def status(self) -> Mapping[str, StreamStatus]:
        return {}

    async def webrtc(self, name: str, offer: str) -> str:
        return "answer"

    @asynccontextmanager
    async def mse(self, name: str) -> AsyncGenerator[Duplex]:
        raise NotImplementedError
        yield

    async def mjpeg(self, name: str) -> MjpegStream:
        raise NotImplementedError

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        return b"\xff\xd8"


class NoSettings(Settings):
    pass


def streams_plugin(engine: EngineDouble) -> Plugin:
    class Streams(Connection[NoSettings]):
        async def start(self) -> None:
            self.spawn(self.streams.serve(engine))

    return Plugin("streams", "Streams", Streams, single=True)


@pytest.fixture
def desk(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Desk:
    desk = desk_machine(tmp_path / "machine")
    monkeypatch.setattr(shelter_webcam, "Machine", lambda: desk.machine)
    monkeypatch.setattr(shelter_webcam, "CHECK_SECONDS", 0.02)
    monkeypatch.setattr(VideoRegistry, "debounce", 0.02)
    return desk


@pytest.fixture
def engine() -> EngineDouble:
    return EngineDouble()


@pytest.fixture
async def live(tmp_path: Path, desk: Desk, engine: EngineDouble) -> AsyncIterator[Running]:
    async with serve(tmp_path / "hub", [NOTES, PLUGIN, streams_plugin(engine)]) as running:
        yield running


def settings(desk: Desk, **changes: JsonValue) -> dict[str, JsonValue]:
    return {"name": "Desk", "device": str(desk.link), **changes}


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def settled(live: Running, connection: str = "webcam") -> str:
    async with asyncio.timeout(WAIT):
        while (info := await live.hub.connections.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info.status


def video(live: Running) -> Video:
    state = live.hub.state.get(CAMERA)
    assert state is not None
    assert isinstance(state.value, Video)
    return state.value


async def test_the_camera_is_published_with_its_format_and_microphone(
    live: Running, desk: Desk, engine: EngineDouble
) -> None:
    await live.hub.connections.add("webcam", settings(desk, width=640, height=480, fps=15))
    assert await settled(live) == "running"

    await until(lambda: bool(engine.synced) and CAMERA in engine.synced[-1])
    assert engine.synced[-1][CAMERA] == Source.device(
        str(desk.link),
        width=640,
        height=480,
        fps=15,
        input="mjpeg",
        audio="hw:CARD=WEBCAM",
        audio_channels=1,
    )
    ws, sync = await synced(live)
    async with ws:
        (camera,) = [e for e in sync["entities"] if e["id"] == CAMERA]
        assert (camera["type"], camera["name"]) == ("video", "Desk")
        assert set(camera["capabilities"]) == {"live", "snapshot", "audio"}
        (page,) = [p for p in sync["pages"] if p["connection"] == "webcam"]
        assert (page["id"], page["title"], page["icon"]) == (CAMERA, "Desk", "camera")
        assert page["entities"] == [CAMERA]


async def test_without_sound_the_stream_has_none(
    live: Running, desk: Desk, engine: EngineDouble
) -> None:
    await live.hub.connections.add("webcam", settings(desk, audio=False))
    assert await settled(live) == "running"

    await until(lambda: bool(engine.synced) and CAMERA in engine.synced[-1])
    assert not engine.synced[-1][CAMERA].has_audio


async def test_owners_only_unless_guests_may_watch(live: Running, desk: Desk) -> None:
    await live.hub.connections.add("webcam", settings(desk))
    await live.hub.connections.add(
        "webcam", settings(desk, name="Door", guests=True), connection="door"
    )
    assert await settled(live) == "running"
    assert await settled(live, "door") == "running"

    ws, sync = await synced(live, "guest")
    async with ws:
        assert [e["id"] for e in sync["entities"] if e["type"] == "video"] == ["door.camera"]
        assert [p["id"] for p in sync["pages"] if p["connection"] in ("webcam", "door")] == [
            "door.camera"
        ]


async def test_a_missing_camera_fails_the_start(live: Running, desk: Desk) -> None:
    desk.unplug()
    await live.hub.connections.add("webcam", settings(desk))

    assert await settled(live) == "error"
    info = await live.hub.connections.get("webcam")
    assert info.problem == f"no camera at {desk.link}"


async def test_an_unplugged_camera_is_the_stream_s_error_until_it_is_back(
    live: Running, desk: Desk
) -> None:
    await live.hub.connections.add("webcam", settings(desk))
    assert await settled(live) == "running"

    desk.unplug()
    await until(lambda: video(live).error == f"no camera at {desk.link}")
    ws, _ = await synced(live)
    async with ws:
        (admin,) = [c for c in await result(ws, 1, "connections.list") if c["id"] == "webcam"]
        assert admin["health"] == {"level": "degraded", "problem": f"no camera at {desk.link}"}

    desk.plug()
    await until(lambda: video(live).error is None)


async def test_a_camera_plugged_back_is_asked_its_formats_again(
    live: Running, desk: Desk, engine: EngineDouble
) -> None:
    await live.hub.connections.add("webcam", settings(desk))
    assert await settled(live) == "running"
    desk.unplug()
    await until(lambda: video(live).error is not None)

    desk.listing.write_text(LISTING.replace("mjpeg", "h264"))
    desk.plug()

    await until(lambda: bool(engine.synced) and engine.synced[-1][CAMERA].input == "h264")
    assert video(live).error is None


async def test_its_device_field_suggests_the_cameras_plugged_in(live: Running, desk: Desk) -> None:
    args: dict[str, JsonValue] = {"plugin": "webcam", "path": ["device"], "settings": {}}
    found = await live.hub.operations.run("connections.suggest", args, OWNER)

    # One camera, though by-path names it twice (usb- and usbv2-).
    assert found == [SuggestionOut(value=str(desk.link), label="C270 HD WEBCAM", detail="USB 5.2")]


def test_a_dev_video_name_becomes_its_usb_port_name(tmp_path: Path) -> None:
    by_path = tmp_path / "by-path"
    by_path.mkdir()
    (by_path / f"{PORT}-video-index0").symlink_to("/dev/video7")
    machine = Machine(by_path=by_path)

    assert machine.stable_name("/dev/video7") == f"{by_path}/{PORT}-video-index0"
    assert machine.stable_name("/dev/video8") == "/dev/video8"
    assert machine.stable_name("rtsp://door.lan/live") == "rtsp://door.lan/live"


def test_a_camera_without_a_microphone_has_none(tmp_path: Path) -> None:
    desk = desk_machine(tmp_path, microphone=False)
    assert desk.machine.microphone(str(desk.link)) is None


async def test_formats_come_from_ffmpeg_and_choose_the_input(tmp_path: Path) -> None:
    desk = desk_machine(tmp_path)
    assert await desk.machine.formats(str(desk.link)) == {"mjpeg", "yuyv422"}
    assert await Machine(ffmpeg=str(tmp_path / "missing")).formats("x") == set()
    assert parse_formats(LISTING) == {"mjpeg", "yuyv422"}
    assert best_input({"h264", "mjpeg"}) == "h264"
    assert best_input({"yuyv422", "nv12"}) == "yuyv422"
    assert best_input(set()) == "mjpeg"


def test_the_hub_finds_the_plugin() -> None:
    assert PLUGIN in installed()
