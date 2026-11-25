"""A camera's live picture on a screen (§7.2): `play` of a stream source, v2's `screen.watch`.

The TV, the library and the Shelter app are the doubles of `screen_home`; the cameras of
`live_home` give two feeds, one that guests may see.
"""

import asyncio
import re
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from hub_http import http_client, hub_app
from live import Running
from live_home import CAMS, DESK, DOOR, Cams
from screen_home import (
    FILM,
    GUEST,
    OWNER,
    SEGMENT,
    TV,
    App,
    app_on,
    films,
    home_with,
    play,
    run,
    run_tv,
    telly,
    until,
    value,
)
from shelter_core import InvalidArguments, PermissionDenied, Role
from shelter_media_plugin.screen.playing import SHELTER_APP


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with home_with(tmp_path, plugins=[CAMS]) as running:
        await running.kernel.start("cams", "cams", Cams)
        yield running


@asynccontextmanager
async def tv_app(home: Running, role: Role = "owner") -> AsyncGenerator[App]:
    app = await app_on(home, role)
    await app.hello()
    await until(lambda: app.player == TV)
    try:
        yield app
    finally:
        await app.close()


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    async with tv_app(home) as app:
        yield app


async def test_play_of_a_camera_turns_the_tv_on_and_sends_it_live(home: Running) -> None:
    await run_tv(home, "media.tv.power", on=False)
    app = await app_on(home)

    async def launcher() -> None:
        await until(lambda: telly(home).calls[-1:] == [("open", SHELTER_APP)])
        await app.hello()

    try:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(launcher())
            await play(home, item=DESK)
        await until(lambda: value(home).state == "playing")
        shown = value(home)
    finally:
        await app.close()

    assert telly(home).calls[-2:] == [("power", True), ("open", SHELTER_APP)]
    sent = app.last()
    assert sent["command"] == "play"
    assert sent["stream"] == {"kind": "live", "stream_source": DESK, "title": "Desk"}
    assert (shown.stream_source, shown.title, shown.item) == (DESK, "Desk", None)
    assert (shown.position, shown.duration) == (None, None)


async def test_the_app_watches_over_mse_through_the_media_connection(
    home: Running, app: App
) -> None:
    await play(home, item=DESK)

    source = app.last()["stream"]["stream_source"]
    _, token = await home.kernel.clients.create("living room tv", "owner")
    async with http_client(hub_app(home.kernel)) as http:
        picture = await http.get(
            f"/c/media/live/{source}/mse",
            params={"codecs": "avc1.640029"},
            headers={"Authorization": f"Bearer {token}"},
        )
    assert picture.status_code == 200
    assert picture.headers["content-type"] == 'video/mp4; codecs="avc1.640029"'
    assert picture.content == SEGMENT


async def test_a_live_picture_has_no_position_and_sends_no_progress(
    home: Running, app: App
) -> None:
    await play(home, item=FILM)
    await until(lambda: films(home).reports[-1:] == [(FILM, 600, "playing", "s1")])

    await play(home, item=DESK)
    await app.report("paused", position=12.0, duration=30.0)
    await until(lambda: value(home).state == "paused")
    assert (value(home).position, value(home).duration) == (None, None)

    with pytest.raises(InvalidArguments, match="live picture"):
        await run(home, "seek", OWNER, position=5)
    with pytest.raises(InvalidArguments, match="live picture"):
        await run(home, "select_track", OWNER, kind="audio", track="1")
    await run(home, "control", OWNER, command="toggle")
    assert app.last() == {"command": "resume"}

    await app.report("idle")
    await until(lambda: value(home).state == "idle")
    assert (value(home).stream_source, value(home).title) == (None, None)
    reports = films(home).reports
    assert [state for _, _, state, _ in reports] == ["playing", "stopped"]  # the film's only


async def test_a_guest_may_not_play_a_camera_it_may_not_see(home: Running, app: App) -> None:
    with pytest.raises(PermissionDenied, match=re.escape(DOOR)):
        await play(home, GUEST, item=DOOR)
    assert app.commands == []

    await play(home, OWNER, item=DOOR)
    assert app.last()["stream"]["stream_source"] == DOOR


async def test_a_tv_paired_as_a_guest_shows_only_what_guests_see(home: Running) -> None:
    async with tv_app(home, "guest") as app:
        with pytest.raises(PermissionDenied, match="paired as a guest"):
            await play(home, OWNER, item=DOOR)
        assert (app.commands, telly(home).calls) == ([], [])  # the TV stays as it is

        await play(home, OWNER, item=DESK)
        assert app.last()["stream"]["stream_source"] == DESK


async def test_play_needs_a_stream_source(home: Running, app: App) -> None:
    with pytest.raises(InvalidArguments, match=r"notes\.diary"):
        await play(home, item="notes.diary")
    assert app.commands == []
