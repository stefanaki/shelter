"""A hub served on a real socket with the media connection, a TV and a library, for the screen
tests. `App` stands in for the Shelter app on the TV, or for the shell in a browser: a client on
the `media.screen` channel."""

import asyncio
import dataclasses
import itertools
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping, Sequence
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from live import NOTES, WAIT, Running, send_channel, serve
from live_home import JPEG, FakeMachine
from shelter_core import (
    Caller,
    Connection,
    ConnectionHost,
    NotFound,
    OperationFailed,
    Percent,
    Plugin,
    Role,
    Settings,
    action,
)
from shelter_media import (
    Cursor,
    Feed,
    ItemId,
    Library,
    LibraryState,
    MediaItem,
    MediaPage,
    MediaSort,
    MediaTrack,
    PlayerState,
    PlayState,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    SubtitleTrack,
    UrlStream,
)
from shelter_media.tv import Command, Message, Tv, TvApp, TvState
from shelter_media_plugin import PLUGIN
from shelter_media_plugin.connection import Media
from shelter_media_plugin.engine import EngineStatus, LiveBody
from shelter_media_plugin.screen.playing import SHELTER_APP, ScreenTimeouts
from shelter_media_plugin.settings import MediaSettings
from websockets.asyncio.client import ClientConnection
from websockets.exceptions import ConnectionClosed

CHANNEL = "media.screen"
TV = "media.tv"  # the screen of the TV `telly.tv`
GUEST = Caller("guest", "phone")
OWNER = Caller("owner", "test")
FILM = "library.films:42"
BURNED = "library.films:burned"  # a transcode with a picture subtitle burned in
HERE = "127.0.0.1"  # where the test's sockets come from
ELSEWHERE = "192.0.2.20"
SEGMENT = b"an MP4 segment"
QUICK = ScreenTimeouts(stream=1.0, connect=1.0, play=1.0, command=1.0, deadline=3.0)


# -- a TV ------------------------------------------------------------------------------


class TellySettings(Settings):
    name: str = "Living room"
    address: str = HERE
    on: bool = True
    broken: bool = False  # its start fails


class TellyTv(Tv[TvState], package="telly", type_name="tv"):
    def __init__(self, name: str) -> None:
        super().__init__("tv", name=name)
        self.calls: list[tuple[str, object]] = []

    async def power(self, on: bool) -> None:
        self.calls.append(("power", on))
        self.update(on=on, app=None)

    async def open(self, app: str | None = None, input: str | None = None) -> None:
        self.calls.append(("open", app))
        if not self.state.on:
            raise OperationFailed("the TV is off")
        self.update(app=app)

    async def remote(self, command: Command | None = None, volume: Percent | None = None) -> None:
        self.calls.append(("remote", command or volume))
        if volume is not None:
            self.update(volume=volume)
        if command in ("mute", "unmute"):
            self.update(muted=command == "mute")

    async def toast(self, message: Message) -> None:
        pass

    @action("Move the TV on the network.")
    async def move(self, address: str) -> None:
        self.update(address=address)


class Telly(Connection[TellySettings]):
    async def start(self) -> None:
        if self.settings.broken:
            raise OperationFailed("the TV is unreachable")
        apps = (TvApp(id="netflix", name="Netflix"), TvApp(id=SHELTER_APP, name="Shelter"))
        state = TvState(
            on=self.settings.on, volume=12, muted=False, address=self.settings.address, apps=apps
        )
        self.add(TellyTv(self.settings.name)).state = state


TELLY = Plugin("telly", "Telly", Telly, types=[TellyTv])


# -- a library -------------------------------------------------------------------------


class Films(Library[LibraryState], package="library", type_name="films"):
    def __init__(self) -> None:
        super().__init__("films", name="Films", guests=True)
        self.requests: list[StreamRequest] = []
        self.reports: list[tuple[str, float, PlayState, str | None]] = []
        self.calls: list[str] = []  # "stream" and "progress <state>", in the order they came
        self.delay = 0.0  # how long its stream takes to start
        self._sessions = itertools.count(1)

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
        if request.item is None:
            raise NotFound("the films have no picture of their own")
        self.requests.append(request)
        self.calls.append("stream")
        await asyncio.sleep(self.delay)
        session = f"s{next(self._sessions)}"
        item = MediaItem(id=request.item, source=self.id, kind="movie", title="First film")
        start = 600.0 if request.start is None else request.start
        audio = (MediaTrack(id="1", label="English"), MediaTrack(id="2", label="French"))
        if request.item == BURNED:
            subtitle = {None: "2", "off": None}.get(request.subtitle, request.subtitle)
            return UrlStream(
                item=item,
                url=f"videos/{session}.m3u8",
                start=start,
                duration=5400,
                audio_tracks=audio,
                audio_track=request.audio_track or "1",
                subtitles=(
                    SubtitleTrack(id="2", label="DVD"),
                    SubtitleTrack(id="3", label="Text", url="videos/3.vtt"),
                ),
                subtitle=subtitle,
                transcoded=True,
                session=session,
            )
        return UrlStream(
            item=item,
            url="videos/42.mp4?static=true",
            start=start,
            duration=5400,
            audio_tracks=audio,
            audio_track="1",
            subtitles=(SubtitleTrack(id="1", label="English", url="videos/1.vtt"),),
            session=session,
        )

    async def progress(
        self, item: ItemId, position: float, state: PlayState, session: str | None
    ) -> None:
        self.reports.append((item, position, state, session))
        self.calls.append(f"progress {state}")


class Cinema(Connection[Settings]):
    async def start(self) -> None:
        self.add(Films()).state = LibraryState()


LIBRARY = Plugin("library", "Library", Cinema, types=[Films])


# -- the media connection --------------------------------------------------------------


class StillEngine:
    """An engine whose every picture is one JPEG, or one MP4 segment over MSE."""

    problem: str | None = None

    async def sync(self, feeds: Mapping[str, Feed]) -> None:
        pass

    async def status(self) -> Mapping[str, EngineStatus]:
        return {}

    async def webrtc(self, name: str, offer: str) -> str:
        return f"answer to {offer}"

    async def mse(self, name: str, codecs: str) -> LiveBody:
        async def chunks() -> AsyncIterator[bytes]:
            yield SEGMENT

        async def close() -> None:
            pass

        return LiveBody(chunks(), f'video/mp4; codecs="{codecs}"', close)

    async def mjpeg(self, name: str) -> LiveBody:
        raise NotFound("no motion here")

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        return JPEG


class QuickMedia(Media):
    timeouts = QUICK

    def __init__(self, host: ConnectionHost[MediaSettings]) -> None:
        super().__init__(host, FakeMachine(), StillEngine(), self.timeouts)


MEDIA = dataclasses.replace(PLUGIN, connection=QuickMedia)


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

    async def hello(self, profile: str = "webos22", kind: str = "tv") -> None:
        self.player = "?"
        await send_channel(self.ws, CHANNEL, profile=profile, kind=kind)

    async def report(self, state: str, **fields: object) -> None:
        await send_channel(self.ws, CHANNEL, state=state, **fields)

    def last(self) -> dict[str, Any]:
        return self.commands[-1]

    async def close(self) -> None:
        await self.ws.close()
        await self._task

    async def _run(self) -> None:
        try:
            async for raw in self.ws:
                msg = json.loads(raw)
                if msg["type"] != "channel" or msg["channel"] != CHANNEL:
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
            await self.report(state, position=command["stream"].get("start"))
        await send_channel(self.ws, CHANNEL, reply=msg["id"], error=error)


# -- the home --------------------------------------------------------------------------


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def value(running: Running, entity_id: str = TV) -> PlayerState:
    state = running.kernel.registry.state(entity_id)
    assert state is not None and isinstance(state.value, PlayerState)
    return state.value


def status(running: Running, entity_id: str) -> str | None:
    state = running.kernel.registry.state(entity_id)
    return state.status if state else None


def telly(running: Running) -> TellyTv:
    tv = running.kernel.running("telly", Telly).entities["tv"]
    assert isinstance(tv, TellyTv)
    return tv


def films(running: Running) -> Films:
    found = running.kernel.running("library", Cinema).entities["films"]
    assert isinstance(found, Films)
    return found


async def play(running: Running, caller: Caller = GUEST, **args: Any) -> object:
    return await running.kernel.call(TV, "media.player.play", args, caller)


async def run(running: Running, op: str, caller: Caller = GUEST, **args: Any) -> object:
    return await running.kernel.call(TV, f"media.player.{op}", args, caller)


async def run_tv(running: Running, op: str, **args: Any) -> object:
    return await running.kernel.call("telly.tv", op, args, OWNER)


@asynccontextmanager
async def home_with(
    tmp_path: Path,
    media: Mapping[str, Any] | None = None,
    *,
    tv: bool = True,
    plugins: Sequence[Plugin] = (),
) -> AsyncGenerator[Running]:
    async with serve(tmp_path, [NOTES, MEDIA, TELLY, LIBRARY, *plugins]) as running:
        kernel = running.kernel
        await kernel.supervisor.add("media", dict(media or {}), connection="media")
        await kernel.until_status("media", "running")
        await kernel.start("library", "library", Cinema)
        if tv:
            await kernel.start("telly", "telly", Telly)
            await until(lambda: kernel.registry.state(TV) is not None)
        yield running


async def app_on(running: Running, role: Role = "owner") -> App:
    return App(await running.connect(await running.token(role)))
