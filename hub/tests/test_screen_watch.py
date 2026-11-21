"""`screen.watch` (§6.3): a camera's live picture on a screen.

The TV, the media source and the Shelter app are the doubles of `test_screen`; a camera
plugin publishes two streams, one that guests may see.
"""

import asyncio
import contextlib
import re
from collections.abc import AsyncGenerator, AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from live import NOTES, WAIT, Running, serve
from shelter.caller import Caller
from shelter.config import Config
from shelter.video import VideoRegistry
from shelter_core import Connection, InvalidArguments, PermissionDenied, Plugin, Settings
from shelter_core.video import Source
from test_screen import (
    FILM,
    LIBRARY,
    SCREEN,
    SHELTER_APP,
    TELLY,
    App,
    library,
    telly,
    until,
    until_status,
    value,
)
from test_video import EngineDouble, streams_plugin
from websockets.asyncio.client import connect

GUEST = Caller("guest", "phone")
OWNER = Caller("owner", "test")
DESK = "cams.desk"  # guests may see it
DOOR = "cams.door"


class NoSettings(Settings):
    pass


class Cams(Connection[NoSettings]):
    async def start(self) -> None:
        self.streams.publish("desk", "Desk", Source.device("/dev/video9"), guests=True)
        self.streams.publish("door", "Door", Source.url("rtsp://door.lan/live"))


CAMS = Plugin("cams", "Cameras", Cams)


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(VideoRegistry, "debounce", 0.05)


@pytest.fixture
def engine() -> EngineDouble:
    return EngineDouble()


@pytest.fixture
async def home(tmp_path: Path, engine: EngineDouble) -> AsyncIterator[Running]:
    plugins = [NOTES, SCREEN, TELLY, LIBRARY, CAMS, streams_plugin(engine)]
    async with serve(tmp_path, plugins, Config(plugins={"screen": {}})) as running:
        for connection in ("library", "cams", "telly"):
            await running.hub.connections.add(connection, {})
            await until_status(running, connection, "running")
        await until(lambda: running.hub.state.get("screen.tv") is not None)
        await until(lambda: running.hub.state.get(DOOR) is not None)
        yield running


@contextlib.asynccontextmanager
async def tv_app(home: Running, role: str = "owner") -> AsyncGenerator[App]:
    app = App(await home.connect(await home.token(role)))
    await app.hello()
    await until(lambda: app.player == "screen.tv")
    try:
        yield app
    finally:
        await app.close()


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    async with tv_app(home) as app:
        yield app


async def watch(home: Running, video: str, caller: Caller = GUEST) -> None:
    await home.hub.operations.run("screen.watch", {"player": "screen.tv", "video": video}, caller)


async def run(home: Running, op: str, **args: Any) -> object:
    return await home.hub.operations.run(op, {"player": "screen.tv", **args}, OWNER)


async def test_watch_turns_the_tv_on_and_sends_the_camera_live(home: Running) -> None:
    await home.hub.operations.run("tv.power", {"tv": "telly.tv", "on": False}, OWNER)
    app = App(await home.connect(await home.token()))

    async def launcher() -> None:
        await until(lambda: telly(home).calls[-1:] == [("open", SHELTER_APP)])
        await app.hello()

    try:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(launcher())
            await watch(home, DESK)
        await until(lambda: value(home).state == "playing")
        shown = value(home)
    finally:
        await app.close()

    assert telly(home).calls[-2:] == [("power", True), ("open", SHELTER_APP)]
    play = app.last()
    assert play["command"] == "play"
    assert {k: play["stream"][k] for k in ("kind", "url", "video", "title", "duration")} == {
        "kind": "live",
        "url": f"/api/video/{DESK}/mse",
        "video": DESK,
        "title": "Desk",
        "duration": None,
    }
    assert (shown.video, shown.title, shown.item) == (DESK, "Desk", None)
    assert (shown.position, shown.duration) == (None, None)


async def test_the_app_watches_through_the_hub_s_video_route(home: Running, app: App) -> None:
    await watch(home, DESK)

    url = home.url.replace("/api/ws", app.last()["stream"]["url"])
    headers = {"Authorization": f"Bearer {await home.token()}"}
    async with connect(url, additional_headers=headers) as socket:
        await socket.send('{"type":"mse"}')
        async with asyncio.timeout(WAIT):
            assert await socket.recv() == '{"type":"mse"}'


async def test_a_live_picture_has_no_position_and_sends_no_progress(
    home: Running, app: App
) -> None:
    await run(home, "media.play", item=FILM)
    await until(lambda: library(home).reports[-1:] == [(FILM, 600, "playing", "s1")])

    await watch(home, DESK)
    await app.report("paused", position=12.0, duration=30.0)
    await until(lambda: value(home).state == "paused")
    assert (value(home).position, value(home).duration) == (None, None)

    with pytest.raises(InvalidArguments, match="live picture"):
        await run(home, "media.seek", position=5)
    with pytest.raises(InvalidArguments, match="live picture"):
        await run(home, "media.select_track", kind="audio", track="1")
    await run(home, "media.control", command="toggle")
    assert app.last() == {"command": "resume"}

    await app.report("idle")
    await until(lambda: value(home).state == "idle")
    assert (value(home).video, value(home).title) == (None, None)
    reports = library(home).reports
    assert [state for _, _, state, _ in reports] == ["playing", "stopped"]  # the film's only


async def test_a_guest_may_not_watch_a_camera_it_may_not_see(home: Running, app: App) -> None:
    with pytest.raises(PermissionDenied, match=re.escape(DOOR)):
        await watch(home, DOOR)
    assert app.commands == []

    await watch(home, DOOR, OWNER)
    assert app.last()["stream"]["video"] == DOOR


async def test_a_tv_paired_as_a_guest_shows_only_what_guests_see(home: Running) -> None:
    async with tv_app(home, "guest") as app:
        with pytest.raises(PermissionDenied, match="paired as a guest"):
            await watch(home, DOOR, OWNER)
        assert (app.commands, telly(home).calls) == ([], [])  # the TV stays as it is

        await watch(home, DESK, OWNER)
        assert app.last()["stream"]["video"] == DESK


async def test_watch_needs_a_video(home: Running, app: App) -> None:
    with pytest.raises(InvalidArguments, match=r"notes\.diary"):
        await watch(home, "notes.diary")
