"""The screen (§7.2): the Shelter app on a TV as a media player of the media connection.

A TV and a library run as test plugins; `App` stands in for the Shelter app on the TV, a
client on the `media.screen` channel of a real socket.
"""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from live import Running
from pydantic import ValidationError
from screen_home import (
    BURNED,
    ELSEWHERE,
    FILM,
    HERE,
    OWNER,
    QUICK,
    TV,
    App,
    app_on,
    films,
    home_with,
    play,
    run,
    run_tv,
    status,
    telly,
    until,
    value,
)
from shelter.discovery import installed
from shelter_core import InvalidArguments, OperationFailed, OperationTimeout, PermissionDenied
from shelter_media import PlayerState, SubtitleTrack, UrlStream
from shelter_media_plugin import PLUGIN
from shelter_media_plugin.screen.entity import FEATURES
from shelter_media_plugin.screen.messages import LiveStream, file_stream
from shelter_media_plugin.screen.playing import SHELTER_APP

OFF = PlayerState(state="off", features=FEATURES)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with home_with(tmp_path) as running:
        yield running


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    tv_app = await app_on(home)
    yield tv_app
    await tv_app.close()


@pytest.fixture
async def playing(home: Running, app: App) -> App:
    await app.hello()
    await until(lambda: app.player == TV)
    await play(home, item=FILM)
    await until(lambda: value(home).state == "playing")
    return app


# -- what the screen is told -----------------------------------------------------------


def test_a_file_s_urls_are_the_media_connection_s_stream_routes() -> None:
    stream = UrlStream(
        url="videos/42.mp4?static=true",
        subtitles=(
            SubtitleTrack(id="1", label="English", url="videos/1.vtt"),
            SubtitleTrack(id="2", label="DVD"),
        ),
    )

    sent = file_stream(stream, "/c/media/stream/library.films")

    assert sent.kind == "url"
    assert sent.url == "/c/media/stream/library.films/videos/42.mp4?static=true"
    assert [t.url for t in sent.subtitles] == ["/c/media/stream/library.films/videos/1.vtt", None]


def test_a_live_picture_names_its_source() -> None:
    live = LiveStream(stream_source="cams.desk", title="Desk")
    assert live.model_dump() == {"kind": "live", "stream_source": "cams.desk", "title": "Desk"}
    with pytest.raises(ValidationError, match="stream_source"):
        LiveStream.model_validate({"title": "Desk"})


# -- who is a screen -------------------------------------------------------------------


def test_the_shipped_plugin_plays_on_screens() -> None:
    assert PLUGIN in installed()
    assert {"media.player.play", "media.player.select_track"} <= PLUGIN.operations.keys()
    assert [t.type_id for t in PLUGIN.types] == ["media.screen"]


async def test_every_tv_has_a_screen_that_is_off_until_the_app_connects(
    home: Running, app: App
) -> None:
    info = home.kernel.registry.info(TV)
    assert info is not None and info.name == "Living room" and info.guests
    assert value(home) == OFF

    await app.hello()
    await until(lambda: app.player == TV)
    assert value(home) == PlayerState(state="idle", volume=12, muted=False, features=FEATURES)
    assert value(home).features.streams

    await app.ws.close()
    await until(lambda: value(home).state == "off")


async def test_a_client_elsewhere_is_taken_once_the_tv_reports_its_address(
    home: Running,
) -> None:
    await run_tv(home, "telly.tv.move", address=ELSEWHERE)
    app = await app_on(home)
    await app.hello()
    await until(lambda: app.player is None)

    await run_tv(home, "telly.tv.move", address=f"::ffff:{HERE}")
    await until(lambda: app.player == TV)
    await app.close()


async def test_a_tv_keeps_its_screen_s_id_while_its_connection_is_down(home: Running) -> None:
    await home.kernel.supervisor.change("telly", {"broken": True})
    await until(lambda: status(home, "telly.tv") != "live")

    await home.kernel.supervisor.change("media", {})
    await home.kernel.until_status("media", "running")

    assert value(home) == OFF
    assert [e.id for e in home.kernel.registry.entities("media.screen")] == [TV]


async def test_a_tv_whose_connection_has_another_plugin_s_id_keeps_its_own_screen(
    home: Running,
) -> None:
    await home.kernel.supervisor.remove("notes")
    await home.kernel.supervisor.add("telly", {"name": "Bedroom"}, connection="notes")
    await until(lambda: status(home, "media.notes_tv") is not None)

    screens = home.kernel.registry.entities("media.screen")
    assert sorted((e.id, e.name) for e in screens) == [
        ("media.notes_tv", "Bedroom"),
        (TV, "Living room"),
    ]


async def test_a_tv_known_by_name(home: Running) -> None:
    await run_tv(home, "telly.tv.move", address="localhost")
    app = await app_on(home)
    await app.hello()
    await until(lambda: app.player == TV)
    await app.close()


async def test_the_app_connecting_before_the_tv_runs_is_taken_later(tmp_path: Path) -> None:
    async with home_with(tmp_path, tv=False) as home:
        app = await app_on(home)
        await app.hello()
        await until(lambda: app.player is None)

        await home.kernel.supervisor.add("telly", {}, connection="telly")
        await until(lambda: app.player == TV)
        assert value(home).state == "idle"
        await app.close()


async def test_a_tv_that_goes_away_takes_its_screen(home: Running, app: App) -> None:
    await app.hello()
    await until(lambda: app.player == TV)

    await home.kernel.supervisor.remove("telly")
    await until(lambda: app.player is None)
    assert home.kernel.registry.state(TV) is None


async def test_a_tv_renamed_while_playing_keeps_its_screen(home: Running, playing: App) -> None:
    await home.kernel.supervisor.change("telly", {"name": "Lounge"})

    await until(lambda: getattr(home.kernel.registry.info(TV), "name", None) == "Lounge")
    assert playing.player == TV
    assert value(home).state == "playing" and value(home).session == "s1"
    await run(home, "control", command="pause")
    assert playing.last() == {"command": "pause"}


async def test_allow_any_names_screens_after_clients(tmp_path: Path) -> None:
    async with home_with(tmp_path, {"allow_any_screen": True}, tv=False) as home:
        a = await app_on(home)
        b = await app_on(home)
        await a.hello()
        await until(lambda: a.player == "media.owner_phone")
        await b.hello(profile="browser")
        await until(lambda: b.player == "media.owner_phone_2")

        await home.kernel.call("media.owner_phone_2", "media.player.play", {"item": FILM})
        assert films(home).requests[-1].profile.name == "browser"

        await a.close()
        await until(lambda: status(home, "media.owner_phone") == "offline")
        await b.close()


# -- playing ---------------------------------------------------------------------------


async def test_play_turns_the_tv_on_opens_the_app_and_loads_the_stream(home: Running) -> None:
    await run_tv(home, "media.tv.power", on=False)
    app = await app_on(home)

    async def launcher() -> None:  # the app loads its page, which says hello
        await until(lambda: telly(home).calls[-1:] == [("open", SHELTER_APP)])
        await app.hello()

    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(launcher())
        await play(home, item=FILM)

    assert telly(home).calls == [("power", False), ("power", True), ("open", SHELTER_APP)]
    sent = app.last()
    assert sent["command"] == "play"
    assert sent["stream"]["kind"] == "url"
    assert sent["stream"]["url"] == "/c/media/stream/library.films/videos/42.mp4?static=true"
    assert sent["stream"]["subtitles"][0]["url"] == "/c/media/stream/library.films/videos/1.vtt"
    assert sent["stream"]["start"] == 600  # resumed
    assert films(home).requests[-1].profile.name == "webOS 22"
    await until(lambda: value(home).state == "playing")
    item = value(home).item
    assert item is not None and item.title == "First film"
    assert (value(home).duration, value(home).session) == (5400, "s1")
    await until(lambda: films(home).reports == [(FILM, 600, "playing", "s1")])
    await app.close()


async def test_play_switches_to_the_app_when_the_tv_shows_something_else(
    home: Running, app: App
) -> None:
    await app.hello()
    await until(lambda: app.player == TV)
    await run_tv(home, "media.tv.open", app="netflix")

    await play(home, item=FILM, resume=False)

    assert telly(home).calls[-1] == ("open", SHELTER_APP)
    assert app.last()["stream"]["start"] == 0


async def test_play_fails_when_the_app_never_connects(home: Running) -> None:
    with pytest.raises(OperationTimeout, match="didn't connect"):
        await play(home, item=FILM)


async def test_a_screen_refusing_to_play_leaves_it_idle(home: Running, app: App) -> None:
    await app.hello()
    await until(lambda: app.player == TV)
    app.refuse = lambda cmd: "MEDIA_ERR_SRC_NOT_SUPPORTED" if cmd["command"] == "play" else None
    reports = len(films(home).reports)

    with pytest.raises(OperationFailed, match="NOT_SUPPORTED"):
        await play(home, item=FILM)

    assert value(home).state == "idle" and value(home).item is None
    assert len(films(home).reports) == reports


async def test_the_screen_bounds_the_source_s_whole_stream_call(home: Running, app: App) -> None:
    await app.hello()
    await until(lambda: app.player == TV)
    films(home).delay = QUICK.stream + 0.5

    with pytest.raises(OperationTimeout):
        await play(home, item=FILM)
    assert app.commands == []

    films(home).delay = QUICK.stream - 0.5
    await play(home, item=FILM)
    assert app.last()["command"] == "play"


async def test_a_guest_may_not_play_from_a_library_guests_do_not_see(
    home: Running, app: App
) -> None:
    await home.kernel.supervisor.set_guests("library.films", False)
    await app.hello()
    await until(lambda: app.player == TV)

    with pytest.raises(PermissionDenied, match=r"library\.films"):
        await play(home, item=FILM)
    assert app.commands == []

    await app.close()
    guest_tv = await app_on(home, "guest")
    await guest_tv.hello()
    await until(lambda: guest_tv.player == TV)
    with pytest.raises(PermissionDenied, match="paired as a guest"):
        await play(home, OWNER, item=FILM)
    assert guest_tv.commands == []
    await guest_tv.close()


# -- while playing ---------------------------------------------------------------------


async def test_reports_become_state_and_progress(home: Running, playing: App) -> None:
    await playing.report("paused", position=700.0)
    await until(lambda: value(home).state == "paused")
    assert value(home).position == 700.0

    await playing.report("idle")
    await until(lambda: value(home).state == "idle")
    assert value(home).item is None
    await playing.report("playing", position=1.0)  # late, after it stopped: ignored
    await until(lambda: films(home).reports[-1][2] == "stopped")

    assert films(home).reports == [
        (FILM, 600, "playing", "s1"),
        (FILM, 700, "paused", "s1"),
        (FILM, 700, "stopped", "s1"),
    ]
    assert value(home).state == "idle"


async def test_controls(home: Running, playing: App) -> None:
    await run(home, "control", command="toggle")
    assert playing.last() == {"command": "pause"}
    await playing.report("paused", position=650.0)
    await until(lambda: value(home).state == "paused")
    await run(home, "control", command="toggle")
    assert playing.last() == {"command": "resume"}
    await run(home, "seek", position=1200)
    assert playing.last() == {"command": "seek", "position": 1200}

    with pytest.raises(InvalidArguments, match="one item at a time"):
        await run(home, "control", command="next")


async def test_volume_is_the_tvs(home: Running, playing: App) -> None:
    await run(home, "volume", level=30, muted=True)

    assert telly(home).calls[-2:] == [("remote", 30), ("remote", "mute")]
    assert (value(home).volume, value(home).muted) == (30, True)
    assert all(c["command"] != "volume" for c in playing.commands)


async def test_a_closed_app_stops_playback(home: Running, playing: App) -> None:
    await playing.close()
    await until(lambda: value(home) == OFF)
    await until(lambda: films(home).reports[-1][2] == "stopped")
    assert films(home).reports[-1] == (FILM, pytest.approx(600, abs=5), "stopped", "s1")

    with pytest.raises(InvalidArguments, match="nothing is playing"):
        await run(home, "seek", position=5)


async def test_an_app_that_does_not_answer(home: Running, playing: App) -> None:
    playing.answer = False
    with pytest.raises(OperationTimeout, match="did not answer"):
        await run(home, "control", command="pause")


async def test_text_subtitles_and_direct_audio_switch_on_the_screen(
    home: Running, playing: App
) -> None:
    plays = len(playing.commands)
    await run(home, "select_track", kind="audio", track="2")
    assert playing.last() == {"command": "select_track", "kind": "audio", "track": "2"}
    await run(home, "select_track", kind="subtitle", track="1")
    await run(home, "select_track", kind="subtitle")

    assert playing.last() == {"command": "select_track", "kind": "subtitle", "track": None}
    assert len(playing.commands) == plays + 3
    assert (value(home).audio_track, value(home).subtitle) == ("2", None)
    with pytest.raises(InvalidArguments, match="no audio track"):
        await run(home, "select_track", kind="audio", track="9")


async def test_changes_only_the_source_can_make_reload_the_stream(
    home: Running, playing: App
) -> None:
    await play(home, item=BURNED)
    first = playing.last()["stream"]
    assert (first["subtitle"], first["session"]) == ("2", "s2")
    await playing.report("playing", position=300.0)
    await until(lambda: value(home).position == 300.0)

    await run(home, "select_track", kind="subtitle", track="3")

    again = playing.last()
    assert again["command"] == "play"
    assert (again["stream"]["subtitle"], again["stream"]["session"]) == ("3", "s3")
    assert again["stream"]["start"] >= 300
    assert films(home).requests[-1].audio_track == "1"
    await until(lambda: value(home).session == "s3")
    stops = [(item, state, session) for item, _, state, session in films(home).reports]
    assert (FILM, "stopped", "s1") in stops and (BURNED, "stopped", "s2") in stops


async def test_another_audio_track_of_a_transcode_reloads_the_stream(
    home: Running, playing: App
) -> None:
    await play(home, item=BURNED)

    await run(home, "select_track", kind="audio", track="2")

    again = playing.last()
    assert again["command"] == "play"
    assert (again["stream"]["audio_track"], again["stream"]["subtitle"]) == ("2", "2")
    assert films(home).requests[-1].subtitle == "2"


async def test_a_tv_removed_while_playing_stops_playback(home: Running, playing: App) -> None:
    await home.kernel.supervisor.remove("telly")

    await until(lambda: playing.player is None)
    await until(lambda: films(home).reports[-1][2] == "stopped")
    assert films(home).reports[-1][3] == "s1"
