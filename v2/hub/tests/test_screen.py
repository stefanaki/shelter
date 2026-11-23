"""The screen plugin (§6.3): the Shelter app on a TV as a media player.

A TV plugin and a media source run as inline plugins; `App` stands in for the Shelter app on
the TV, a client on the `screen` channel of a real socket.
"""

import asyncio
import contextlib
import itertools
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from pathlib import Path
from typing import Any, ClassVar

import pytest
from live import NOTES, WAIT, Running, send_channel, serve
from shelter.caller import Caller
from shelter.config import Config
from shelter.discovery import installed
from shelter.screen import PLUGIN, Screen
from shelter_core import (
    Connection,
    InvalidArguments,
    OperationFailed,
    OperationTimeout,
    Plugin,
    Ref,
    Scope,
    Settings,
    action,
    media,
    tv,
)
from shelter_core.media import (
    MediaItem,
    MediaPage,
    MediaPlayer,
    MediaSource,
    MediaTrack,
    Stream,
    StreamRequest,
    SubtitleTrack,
)
from shelter_core.tv import Television
from websockets.asyncio.client import ClientConnection
from websockets.exceptions import ConnectionClosed

GUEST = Caller("guest", "phone")
OWNER = Caller("owner", "test")
FILM = "library.films:42"
BURNED = "library.films:burned"  # a transcode with a picture subtitle burned in
SHELTER_APP = "org.shelter.tv"
HERE = "127.0.0.1"  # where the test's sockets come from
ELSEWHERE = "192.0.2.20"


class QuickScreen(Screen):
    connect_timeout: ClassVar[float] = 1.0
    play_timeout: ClassVar[float] = 1.0
    command_timeout: ClassVar[float] = 1.0


SCREEN = Plugin("screen", "Screens", QuickScreen, single=True)


# -- a TV ------------------------------------------------------------------------------


class TellySettings(Settings):
    address: str = HERE
    on: bool = True


class Telly(Connection[TellySettings], tv.Tv):
    def __init__(self, scope: Scope, settings: TellySettings) -> None:
        super().__init__(scope, settings)
        self.calls: list[tuple[str, object]] = []

    async def start(self) -> None:
        apps = ["netflix", SHELTER_APP]
        tv = Television(on=self.settings.on, volume=12, muted=False, address=self.settings.address)
        self.entities.add("tv", Television, "Living room", options={"apps": apps}).set(tv)

    def _value(self) -> Television:
        state = self.hub.state(f"{self.id}.tv")
        assert state is not None and isinstance(state.value, Television)
        return state.value

    async def power(self, tv: Ref[Television], on: bool) -> None:
        self.calls.append(("power", on))
        self.entities["tv"].update(on=on, app=None)

    async def open(
        self, tv: Ref[Television], app: str | None = None, input: str | None = None
    ) -> None:
        self.calls.append(("open", app))
        if not self._value().on:
            raise OperationFailed("the TV is off")
        self.entities["tv"].update(app=app)

    async def remote(
        self, tv: Ref[Television], command: tv.Command | None = None, volume: int | None = None
    ) -> None:
        self.calls.append(("remote", command or volume))
        if volume is not None:
            self.entities["tv"].update(volume=volume)
        if command in ("mute", "unmute"):
            self.entities["tv"].update(muted=command == "mute")

    async def toast(self, tv: Ref[Television], message: str) -> None:
        pass

    @action("Move the TV on the network.")
    async def move(self, tv: Ref[Television], address: str) -> None:
        self.entities["tv"].update(address=address)


TELLY = Plugin("telly", "Telly", Telly, types=[])


# -- a media source --------------------------------------------------------------------


class LibrarySettings(Settings):
    pass


class Library(Connection[LibrarySettings], media.Source):
    def __init__(self, scope: Scope, settings: LibrarySettings) -> None:
        super().__init__(scope, settings)
        self.requests: list[StreamRequest] = []
        self.reports: list[tuple[str, float, str, str | None]] = []
        self.events: list[str] = []  # "stream" and "progress <state>", in the order they came
        self._sessions = itertools.count(1)

    async def start(self) -> None:
        self.entities.add("films", MediaSource, "Films", guests=True).set(MediaSource())

    async def browse(
        self,
        source: Ref[MediaSource],
        node: media.ItemId | None = None,
        cursor: media.Cursor | None = None,
        sort: media.MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self,
        source: Ref[MediaSource],
        query: media.SearchText,
        cursor: media.Cursor | None = None,
        kinds: media.SearchKinds | None = None,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream:
        self.requests.append(request)
        self.events.append("stream")
        session = f"s{next(self._sessions)}"
        item = MediaItem(id=request.item, source=source.id, kind="movie", title="First film")
        start = 600.0 if request.start is None else request.start
        audio = (MediaTrack(id="1", label="English"), MediaTrack(id="2", label="French"))
        if request.item == BURNED:
            subtitle = {None: "2", "off": None}.get(request.subtitle, request.subtitle)
            return Stream(
                item=item,
                url=f"http://films.test/{session}.m3u8",
                start=start,
                duration=5400,
                audio_tracks=audio,
                audio_track=request.audio_track or "1",
                subtitles=(
                    SubtitleTrack(id="2", label="DVD"),
                    SubtitleTrack(id="3", label="Text", url="http://films.test/3.vtt"),
                ),
                subtitle=subtitle,
                transcoded=True,
                session=session,
            )
        return Stream(
            item=item,
            url=f"http://films.test/42.mp4?for={request.profile.name}",
            start=start,
            duration=5400,
            audio_tracks=audio,
            audio_track="1",
            subtitles=(SubtitleTrack(id="1", label="English", url="http://films.test/1.vtt"),),
            session=session,
        )

    async def progress(
        self,
        source: Ref[MediaSource],
        item: media.ItemId,
        position: float,
        state: media.PlayState,
        session: str | None,
    ) -> None:
        self.reports.append((item, position, state, session))
        self.events.append(f"progress {state}")


LIBRARY = Plugin("library", "Library", Library, types=[MediaSource])


# -- the Shelter app on the TV ---------------------------------------------------------


class App:
    """Plays what it is told, unless `refuse` names an error, and reports it at once.
    `blocked`: a browser that may not start sound without a tap, so it loads paused."""

    def __init__(self, ws: ClientConnection) -> None:
        self.ws = ws
        self.player: str | None = "?"
        self.commands: list[dict[str, Any]] = []
        self.refuse: Callable[[dict[str, Any]], str | None] = lambda _: None
        self.answer = True
        self.blocked = False
        self._task = asyncio.create_task(self._run())

    async def hello(self, profile: str = "webos22", **fields: str) -> None:
        self.player = "?"
        await send_channel(self.ws, "screen", profile=profile, **fields)

    async def report(self, state: str, **fields: object) -> None:
        await send_channel(self.ws, "screen", state=state, **fields)

    def last(self) -> dict[str, Any]:
        return self.commands[-1]

    async def close(self) -> None:
        await self.ws.close()
        await self._task

    async def _run(self) -> None:
        try:
            async for raw in self.ws:
                msg = json.loads(raw)
                if msg["type"] != "channel" or msg["channel"] != "screen":
                    continue
                if "id" in msg:
                    await self._command(msg)
                elif "player" in msg:
                    self.player = msg["player"]
        except ConnectionClosed:
            pass

    async def _command(self, msg: dict[str, Any]) -> None:
        command = {k: v for k, v in msg.items() if k not in ("type", "channel", "id")}
        self.commands.append(command)
        if not self.answer:
            return
        error = self.refuse(command)
        if not error and command["command"] == "play":
            state = "paused" if self.blocked else "playing"
            await self.report(state, position=command["stream"]["start"])
        await send_channel(self.ws, "screen", reply=msg["id"], error=error)


# -- fixtures --------------------------------------------------------------------------


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def value(running: Running, entity_id: str = "screen.tv") -> MediaPlayer:
    state = running.hub.state.get(entity_id)
    assert state is not None and isinstance(state.value, MediaPlayer)
    return state.value


def status(running: Running, entity_id: str) -> str | None:
    state = running.hub.state.get(entity_id)
    return state.status if state else None


def instance[C](running: Running, entity_id: str, cls: type[C]) -> C:
    _, connection = running.hub.operations.target(entity_id)
    assert isinstance(connection, cls)
    return connection


def telly(running: Running) -> Telly:
    return instance(running, "telly.tv", Telly)


def library(running: Running) -> Library:
    return instance(running, "library.films", Library)


async def run(running: Running, op: str, **args: Any) -> object:
    return await running.hub.operations.run(op, args, GUEST)


async def run_tv(running: Running, op: str, **args: Any) -> object:
    return await running.hub.operations.run(op, {"tv": "telly.tv", **args}, OWNER)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with home_with(tmp_path) as running:
        yield running


@contextlib.asynccontextmanager
async def home_with(
    tmp_path: Path, screen: dict[str, Any] | None = None, *, tv: bool = True
) -> AsyncGenerator[Running]:
    config = Config(plugins={"screen": screen or {}})
    async with serve(tmp_path, [NOTES, SCREEN, TELLY, LIBRARY], config) as running:
        await running.hub.connections.add("library", {})
        await until_status(running, "library", "running")
        if tv:
            await running.hub.connections.add("telly", {})
            await until(lambda: running.hub.state.get("screen.tv") is not None)
        yield running


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    tv_app = App(await home.connect(await home.token()))
    yield tv_app
    await tv_app.close()


@pytest.fixture
async def playing(home: Running, app: App) -> App:
    await app.hello()
    await until(lambda: app.player == "screen.tv")
    await run(home, "media.play", player="screen.tv", item=FILM)
    await until(lambda: value(home).state == "playing")
    return app


# -- who is a screen -------------------------------------------------------------------


def test_the_shipped_plugin_is_single_and_plays_media() -> None:
    assert PLUGIN in installed()
    assert PLUGIN.single
    assert {"media.play", "media.select_track"} <= PLUGIN.operations.keys()


async def test_every_tv_has_a_screen_that_is_off_until_the_app_connects(
    home: Running, app: App
) -> None:
    entity, _ = home.hub.operations.target("screen.tv")
    assert entity.name == "Living room"
    assert value(home) == MediaPlayer(state="off")

    await app.hello()
    await until(lambda: app.player == "screen.tv")
    assert value(home) == MediaPlayer(state="idle", volume=12, muted=False)

    await app.ws.close()
    await until(lambda: value(home).state == "off")


async def test_a_client_elsewhere_is_taken_once_the_tv_reports_its_address(
    tmp_path: Path,
) -> None:
    async with home_with(tmp_path) as home:
        await run_tv(home, "telly.move", address=ELSEWHERE)
        app = App(await home.connect(await home.token()))
        await app.hello()
        await until(lambda: app.player is None)

        await run_tv(home, "telly.move", address=f"::ffff:{HERE}")
        await until(lambda: app.player == "screen.tv")
        await app.close()


async def test_a_tv_known_by_name(tmp_path: Path) -> None:
    async with home_with(tmp_path) as home:
        await run_tv(home, "telly.move", address="localhost")
        app = App(await home.connect(await home.token()))
        await app.hello()
        await until(lambda: app.player == "screen.tv")
        await app.close()


async def test_the_app_connecting_before_the_tv_runs_is_taken_later(tmp_path: Path) -> None:
    async with home_with(tmp_path, tv=False) as home:
        app = App(await home.connect(await home.token()))
        await app.hello()
        await until(lambda: app.player is None)

        await home.hub.connections.add("telly", {})
        await until(lambda: app.player == "screen.tv")
        assert value(home).state == "idle"
        await app.close()


async def test_a_tv_that_goes_away_takes_its_screen(home: Running, app: App) -> None:
    await app.hello()
    await until(lambda: app.player == "screen.tv")

    await home.hub.connections.remove("telly")
    await until(lambda: app.player is None)
    assert home.hub.state.get("screen.tv") is None


async def test_allow_any_names_screens_after_clients(tmp_path: Path) -> None:
    async with home_with(tmp_path, {"allow_any": True}, tv=False) as home:
        a = App(await home.connect(await home.token()))
        b = App(await home.connect(await home.token()))
        await a.hello()
        await until(lambda: a.player == "screen.owner_phone")
        await b.hello(profile="browser")
        await until(lambda: b.player == "screen.owner_phone_2")

        await run(home, "media.play", player="screen.owner_phone_2", item=FILM)
        assert library(home).requests[-1].profile.name == "browser"

        await a.close()
        await until(lambda: status(home, "screen.owner_phone") == "offline")
        await b.close()


# -- playing ---------------------------------------------------------------------------


async def test_play_turns_the_tv_on_opens_the_app_and_loads_the_stream(
    tmp_path: Path,
) -> None:
    async with home_with(tmp_path) as home:
        await run_tv(home, "tv.power", on=False)
        app = App(await home.connect(await home.token()))

        async def launcher() -> None:  # the app loads its page, which says hello
            await until(lambda: telly(home).calls[-1:] == [("open", SHELTER_APP)])
            await app.hello()

        launching = asyncio.create_task(launcher())
        await run(home, "media.play", player="screen.tv", item=FILM)
        await launching

        assert telly(home).calls == [("power", False), ("power", True), ("open", SHELTER_APP)]
        play = app.last()
        assert play["command"] == "play"
        assert play["stream"]["start"] == 600  # resumed
        assert library(home).requests[-1].profile.name == "webOS 22"
        await until(lambda: value(home).state == "playing")
        item = value(home).item
        assert item is not None and item.title == "First film"
        assert (value(home).duration, value(home).session) == (5400, "s1")
        await until(lambda: library(home).reports == [(FILM, 600, "playing", "s1")])
        await app.close()


async def test_play_switches_to_the_app_when_the_tv_shows_something_else(
    home: Running, app: App
) -> None:
    await app.hello()
    await until(lambda: app.player == "screen.tv")
    await run_tv(home, "tv.open", app="netflix")

    await run(home, "media.play", player="screen.tv", item=FILM, resume=False)

    assert telly(home).calls[-1] == ("open", SHELTER_APP)
    assert app.last()["stream"]["start"] == 0


async def test_play_fails_when_the_app_never_connects(home: Running) -> None:
    with pytest.raises(OperationTimeout, match="didn't connect"):
        await run(home, "media.play", player="screen.tv", item=FILM)


async def test_a_screen_refusing_to_play_leaves_it_idle(home: Running, app: App) -> None:
    await app.hello()
    await until(lambda: app.player == "screen.tv")
    app.refuse = lambda cmd: "MEDIA_ERR_SRC_NOT_SUPPORTED" if cmd["command"] == "play" else None
    reports = len(library(home).reports)

    with pytest.raises(OperationFailed, match="NOT_SUPPORTED"):
        await run(home, "media.play", player="screen.tv", item=FILM)

    assert value(home).state == "idle" and value(home).item is None
    assert len(library(home).reports) == reports


# -- while playing ---------------------------------------------------------------------


async def test_reports_become_state_and_progress(home: Running, playing: App) -> None:
    await playing.report("paused", position=700.0)
    await until(lambda: value(home).state == "paused")
    assert value(home).position == 700.0

    await playing.report("idle")
    await until(lambda: value(home).state == "idle")
    assert value(home).item is None
    await playing.report("playing", position=1.0)  # late, after it stopped: ignored
    await until(lambda: library(home).reports[-1][2] == "stopped")

    assert library(home).reports == [
        (FILM, 600, "playing", "s1"),
        (FILM, 700, "paused", "s1"),
        (FILM, 700, "stopped", "s1"),
    ]
    assert value(home).state == "idle"


async def test_controls(home: Running, playing: App) -> None:
    await run(home, "media.control", player="screen.tv", command="toggle")
    assert playing.last() == {"command": "pause"}
    await playing.report("paused", position=650.0)
    await until(lambda: value(home).state == "paused")
    await run(home, "media.control", player="screen.tv", command="toggle")
    assert playing.last() == {"command": "resume"}
    await run(home, "media.seek", player="screen.tv", position=1200)
    assert playing.last() == {"command": "seek", "position": 1200}

    with pytest.raises(InvalidArguments, match="one item at a time"):
        await run(home, "media.control", player="screen.tv", command="next")


async def test_volume_is_the_tvs(home: Running, playing: App) -> None:
    await run(home, "media.volume", player="screen.tv", level=30, muted=True)

    assert telly(home).calls[-2:] == [("remote", 30), ("remote", "mute")]
    assert (value(home).volume, value(home).muted) == (30, True)
    assert all(c["command"] != "volume" for c in playing.commands)


async def test_a_closed_app_stops_playback(home: Running, playing: App) -> None:
    await playing.close()
    await until(lambda: value(home) == MediaPlayer(state="off"))
    await until(lambda: library(home).reports[-1][2] == "stopped")
    assert library(home).reports[-1] == (FILM, pytest.approx(600, abs=5), "stopped", "s1")

    with pytest.raises(InvalidArguments, match="nothing is playing"):
        await run(home, "media.seek", player="screen.tv", position=5)


async def test_an_app_that_does_not_answer(home: Running, playing: App) -> None:
    playing.answer = False
    with pytest.raises(OperationTimeout, match="did not answer"):
        await run(home, "media.control", player="screen.tv", command="pause")


async def test_text_subtitles_and_direct_audio_switch_on_the_screen(
    home: Running, playing: App
) -> None:
    plays = len(playing.commands)
    await run(home, "media.select_track", player="screen.tv", kind="audio", track="2")
    assert playing.last() == {"command": "select_track", "kind": "audio", "track": "2"}
    await run(home, "media.select_track", player="screen.tv", kind="subtitle", track="1")
    await run(home, "media.select_track", player="screen.tv", kind="subtitle")

    assert playing.last() == {"command": "select_track", "kind": "subtitle", "track": None}
    assert len(playing.commands) == plays + 3
    assert (value(home).audio_track, value(home).subtitle) == ("2", None)
    with pytest.raises(InvalidArguments, match="no audio track"):
        await run(home, "media.select_track", player="screen.tv", kind="audio", track="9")


async def test_changes_only_the_source_can_make_reload_the_stream(
    home: Running, playing: App
) -> None:
    await run(home, "media.play", player="screen.tv", item=BURNED)
    first = playing.last()["stream"]
    assert (first["subtitle"], first["session"]) == ("2", "s2")
    await playing.report("playing", position=300.0)
    await until(lambda: value(home).position == 300.0)

    await run(home, "media.select_track", player="screen.tv", kind="subtitle", track="3")

    again = playing.last()
    assert again["command"] == "play"
    assert (again["stream"]["subtitle"], again["stream"]["session"]) == ("3", "s3")
    assert again["stream"]["start"] >= 300
    assert library(home).requests[-1].audio_track == "1"
    await until(lambda: value(home).session == "s3")
    stops = [(item, state, session) for item, _, state, session in library(home).reports]
    assert (FILM, "stopped", "s1") in stops and (BURNED, "stopped", "s2") in stops


async def test_another_audio_track_of_a_transcode_reloads_the_stream(
    home: Running, playing: App
) -> None:
    await run(home, "media.play", player="screen.tv", item=BURNED)

    await run(home, "media.select_track", player="screen.tv", kind="audio", track="2")

    again = playing.last()
    assert again["command"] == "play"
    assert (again["stream"]["audio_track"], again["stream"]["subtitle"]) == ("2", "2")
    assert library(home).requests[-1].subtitle == "2"


async def test_a_tv_removed_while_playing_stops_playback(home: Running, playing: App) -> None:
    await home.hub.connections.remove("telly")

    await until(lambda: playing.player is None)
    await until(lambda: library(home).reports[-1][2] == "stopped")
    assert library(home).reports[-1][3] == "s1"
