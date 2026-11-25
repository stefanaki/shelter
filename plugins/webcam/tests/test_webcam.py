"""The webcam plugin in a real hub with the media connection, against a double of the
machine at its I/O edge: a `/dev`, `/sys` and `/proc` tree of its own and an `ffmpeg` that
only lists formats. An engine double stands in for go2rtc and records the feeds it is
given; the camera's picture comes through the media connection's `live/` routes."""

import dataclasses
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from assembled import hub_paths, make_hub
from fake_systemd import FakeSystemd
from live_doubles import RecordingEngine, quick_live
from live_home import JPEG, FakeMachine, Home, go2rtc_at, running, until
from pydantic import JsonValue
from shelter.admin.models import SuggestionOut
from shelter.discovery import installed
from shelter.uis import find_ui
from shelter_core import Caller, ConnectionHost, Plugin
from shelter_media import Feed
from shelter_webcam import PLUGIN
from shelter_webcam.connection import Webcam
from shelter_webcam.devices import Machine, best_input, parse_formats
from shelter_webcam.entities import Camera, CameraFeatures, CameraState
from shelter_webcam.settings import WebcamSettings
from shelter_webcam.suggestions import suggestions

OWNER = Caller("owner", "phone")
CAMERA = "webcam.camera"
PORT = "pci-0000:00:14.0-usb-0:5.2:1.0"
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


def webcam_on(desk: Desk) -> Plugin:
    """The webcam plugin on `desk`, which it checks for its camera often."""

    class OnDesk(Webcam):
        def __init__(self, host: ConnectionHost[WebcamSettings]) -> None:
            super().__init__(host, desk.machine, check_seconds=0.02)

    return dataclasses.replace(PLUGIN, connection=OnDesk, suggest=suggestions(lambda: desk.machine))


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    quick_live(monkeypatch)


@pytest.fixture
def desk(tmp_path: Path) -> Desk:
    return desk_machine(tmp_path / "machine")


@pytest.fixture
def engine() -> RecordingEngine:
    return RecordingEngine()


@pytest.fixture
async def home(tmp_path: Path, desk: Desk, engine: RecordingEngine) -> AsyncIterator[Home]:
    go2rtc = go2rtc_at(tmp_path)
    async with running(
        tmp_path, go2rtc, FakeSystemd(), FakeMachine(), plugins=[webcam_on(desk)], engine=engine
    ) as found:
        yield found


async def add(home: Home, desk: Desk, connection: str = "webcam", **changes: JsonValue) -> None:
    settings: dict[str, JsonValue] = {"name": "Desk", "device": str(desk.link), **changes}
    await home.kernel.supervisor.add("webcam", settings, connection=connection)


def camera(home: Home, entity_id: str = CAMERA) -> CameraState:
    found = home.kernel.registry.entity(entity_id)
    assert isinstance(found, Camera)
    return found.state


async def test_the_camera_s_feed_reaches_the_engine_with_its_format_and_microphone(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk, width=640, height=480, fps=15)
    await home.kernel.until_status("webcam", "running")

    await until(lambda: engine.feed(CAMERA) is not None)
    assert engine.feed(CAMERA) == Feed.device(
        str(desk.link),
        width=640,
        height=480,
        fps=15,
        input="mjpeg",
        audio="hw:CARD=WEBCAM",
        audio_channels=1,
    )
    info = home.kernel.registry.info(CAMERA)
    assert info is not None
    assert (info.name, info.types) == ("Desk", ("webcam.camera", "media.stream_source"))
    # The media connection tells the camera how its picture goes: encoded, with sound.
    await until(lambda: camera(home).codec is not None)
    assert camera(home) == CameraState(
        streaming=False,
        size="640x480",
        codec="h264",
        audio=True,
        features=CameraFeatures(audio=True),
    )


async def test_without_sound_the_feed_has_none(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk, audio=False)

    await until(lambda: engine.feed(CAMERA) is not None)
    feed = engine.feed(CAMERA)
    assert feed is not None and not feed.has_audio
    assert not camera(home).features.audio


async def test_the_card_s_picture_comes_through_the_media_connection(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk)
    await until(lambda: engine.feed(CAMERA) is not None)

    snapshot = await home.snapshot(CAMERA)
    mjpeg = await home.get(f"live/{CAMERA}/mjpeg")

    assert (snapshot.status_code, snapshot.content) == (200, JPEG)
    assert (mjpeg.status_code, mjpeg.content) == (200, b"--frame\r\n" + JPEG)


async def test_the_camera_keeps_who_watches_in_its_state(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk)
    await until(lambda: engine.feed(CAMERA) is not None)

    engine.watching(CAMERA, viewers=2, codec="h264", audio=True)
    await home.snapshot(CAMERA)  # a viewer wakes the media connection's polling

    await until(lambda: camera(home).viewers == 2)
    state = camera(home)
    assert (state.streaming, state.size, state.codec, state.audio, state.error) == (
        True,
        "1280x960",
        "h264",
        True,
        None,
    )


async def test_owners_only_unless_guests_may_watch(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk)
    await add(home, desk, connection="door", name="Door", guests=True)
    await until(lambda: engine.feed(CAMERA) is not None and engine.feed("door.camera") is not None)

    assert (await home.snapshot("door.camera", role="guest")).status_code == 200
    assert (await home.snapshot(CAMERA, role="guest")).status_code == 404
    assert (await home.get(f"live/{CAMERA}/mjpeg", role="guest")).status_code == 404
    assert (await home.snapshot(CAMERA)).status_code == 200


async def test_a_missing_camera_fails_the_start(home: Home, desk: Desk) -> None:
    desk.unplug()
    await add(home, desk)

    await home.kernel.until_status("webcam", "error")
    info = await home.kernel.supervisor.get("webcam")
    assert info.problem == f"no camera at {desk.link}"


async def test_an_unplugged_camera_refuses_viewers_with_its_error_until_it_is_back(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk)
    await until(lambda: engine.feed(CAMERA) is not None)

    desk.unplug()
    await until(lambda: camera(home).error == f"no camera at {desk.link}")
    refused = await home.snapshot(CAMERA)
    assert refused.status_code == 503
    assert f"no camera at {desk.link}" in refused.text
    health = await home.kernel.until_health("webcam", lambda h: h.level == "degraded")
    assert health.problem == f"no camera at {desk.link}"

    desk.plug()
    await until(lambda: camera(home).error is None)
    assert (await home.snapshot(CAMERA)).status_code == 200


async def test_a_camera_plugged_back_is_asked_its_formats_again(
    home: Home, desk: Desk, engine: RecordingEngine
) -> None:
    await add(home, desk)
    await until(lambda: engine.feed(CAMERA) is not None)
    desk.unplug()
    await until(lambda: camera(home).error is not None)

    desk.listing.write_text(LISTING.replace("mjpeg", "h264"))
    desk.plug()
    await until(lambda: camera(home).error is None)
    # The new feed reaches the engine before the viewer's picture.
    assert (await home.snapshot(CAMERA)).status_code == 200

    feed = engine.feed(CAMERA)
    assert feed is not None and feed.input == "h264"


async def test_its_device_field_suggests_the_cameras_plugged_in(tmp_path: Path, desk: Desk) -> None:
    args: dict[str, JsonValue] = {"plugin": "webcam", "path": ["device"], "settings": {}}
    hub = make_hub(hub_paths(tmp_path / "hub"), [webcam_on(desk)])
    async with hub.running():
        found = await hub.supervisor.operations.call(
            "connections", "connections.suggest", args, OWNER
        )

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


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
