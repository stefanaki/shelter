"""A screen's operations (§7.2).

Playing means: turn the TV on, put the Shelter app in front, wait for it on the `screen`
channel, get a stream from the playable's source and send it. The app's reports become the
player's state and go on to the library as progress.
"""

import asyncio
import dataclasses
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from pydantic import ValidationError
from shelter_core import (
    Caller,
    ConnectionUnavailable,
    EntityInfo,
    Hub,
    InvalidArguments,
    OperationFailed,
    OperationTimeout,
    Percent,
    PermissionDenied,
)
from shelter_media import (
    SUBTITLES_OFF,
    Command,
    Playable,
    Position,
    StreamRequest,
    StreamSource,
    Track,
    TrackKind,
    UrlStream,
    playable_source,
)
from shelter_media.tv import Tv, TvState

from shelter_media_plugin.screen.messages import (
    FileStream,
    LiveStream,
    ScreenCommand,
    ScreenControl,
    ScreenPlay,
    ScreenReply,
    ScreenSeek,
    ScreenSelectTrack,
    ScreenVolume,
    file_stream,
)
from shelter_media_plugin.screen.records import Loaded, Screen
from shelter_media_plugin.screen.screens import Screens

SHELTER_APP = "org.shelter.tv"  # the launcher's webOS app id


@dataclass(frozen=True, slots=True)
class ScreenTimeouts:
    """`stream`: the source's whole `stream` call. `deadline` is under play's own 90 s, so
    the step that lapsed is the error. `web_grace`: how long a web client's player outlives
    its client, so a reload keeps it."""

    stream: float
    connect: float = 60.0  # TV on, app launched, page loaded, socket open
    play: float = 45.0  # the app answers once the video plays or fails
    command: float = 8.0  # under the operations' own 10 s
    deadline: float = 85.0
    web_grace: float = 30.0


class Playing:
    """`settled` waits until the channel events and the progress reports queued so far are
    handled; `tv_changed` until a TV's state next changes."""

    def __init__(
        self,
        *,
        screens: Screens,
        hub: Hub,
        connection: str,
        channel: str,
        timeouts: ScreenTimeouts,
        settled: Callable[[], Awaitable[None]],
        tv_changed: Callable[[], Awaitable[None]],
    ) -> None:
        self._screens = screens
        self._hub = hub
        self._connection = connection
        self._channel = channel
        self._timeouts = timeouts
        self._settled = settled
        self._tv_changed = tv_changed

    async def play(self, screen: Screen, item: Playable, caller: Caller, resume: bool) -> None:
        source = self._source(playable_source(item))
        self._may_show(screen, source, caller)  # before the TV turns on, when the app is known
        request = StreamRequest(
            item=None if item == source.id else item,
            profile=screen.profile,
            start=None if resume else 0.0,
        )
        try:
            async with asyncio.timeout(self._timeouts.deadline):
                await self._bring_up(screen)
                self._may_show(screen, source, caller)
                await self._load(screen, source, request)
        except TimeoutError:
            raise OperationTimeout(f"{screen.name} didn't start playing in time") from None

    async def control(self, screen: Screen, command: Command) -> None:
        if command in ("next", "previous"):
            raise InvalidArguments(f"{screen.name} plays one item at a time")
        self._playing(screen)
        if command == "toggle":
            playing = self._screens.value(screen).state in ("playing", "buffering")
            command = "pause" if playing else "play"
        await self._command(
            screen, ScreenControl(command="resume" if command == "play" else command)
        )

    async def seek(self, screen: Screen, position: Position) -> None:
        self._a_file(screen)
        await self._command(screen, ScreenSeek(command="seek", position=position))

    async def volume(self, screen: Screen, level: Percent | None, muted: bool | None) -> None:
        if screen.tv is None:
            await self._command(screen, ScreenVolume(command="volume", level=level, muted=muted))
            changes = {"volume": level, "muted": muted}
            self._screens.update(screen, **{k: v for k, v in changes.items() if v is not None})
            return
        # The TV's own volume: what its remote changes too.
        tv = self._hub.get(Tv, screen.tv)
        if level is not None:
            await tv.remote(volume=level)
        if muted is not None:
            await tv.remote("mute" if muted else "unmute")
        value = self._screens.tv_value(screen)
        self._screens.update(
            screen,
            volume=level if level is not None or value is None else value.volume,
            muted=muted if muted is not None or value is None else value.muted,
        )

    async def select_track(self, screen: Screen, kind: TrackKind, track: Track | None) -> None:
        stream = self._a_file(screen)
        if kind == "audio":
            if track is None or track not in {t.id for t in stream.audio_tracks}:
                raise InvalidArguments(f"no audio track {track!r}")
            if stream.transcoded:
                return await self._reload(screen, audio_track=track)
        else:
            subtitles = {t.id: t for t in stream.subtitles}
            if track is not None and track not in subtitles:
                raise InvalidArguments(f"no subtitle {track!r}")
            current = subtitles.get(stream.subtitle or "")
            wanted = subtitles.get(track or "")
            # A picture subtitle is burned into the video: only the source can change it.
            if (current and current.url is None) or (wanted and wanted.url is None):
                return await self._reload(screen, subtitle=track or SUBTITLES_OFF)
        await self._command(
            screen, ScreenSelectTrack(command="select_track", kind=kind, track=track)
        )
        field = "audio_track" if kind == "audio" else "subtitle"
        loaded = screen.loaded
        if loaded is not None and loaded.stream is stream:
            changed = stream.model_copy(update={field: track})
            screen.loaded = dataclasses.replace(loaded, stream=changed)
            self._screens.update(screen, **{field: track})

    # -- playing ----------------------------------------------------------------------

    def _source(self, source_id: str) -> EntityInfo:
        found = next((s for s in self._hub.entities(StreamSource) if s.id == source_id), None)
        if found is None:
            raise InvalidArguments(f"{source_id} is no stream source")
        return found

    def _may_show(self, screen: Screen, source: EntityInfo, caller: Caller) -> None:
        if caller.role == "guest" and not source.guests:
            raise PermissionDenied(f"guests may not see {source.id}")
        # The app watches with its own token, so its role limits what the screen shows.
        client = screen.client
        if client is not None and client.role == "guest" and not source.guests:
            raise PermissionDenied(
                f"{screen.name} is paired as a guest: it shows only what guests see"
            )

    async def _bring_up(self, screen: Screen) -> None:
        """Turn the TV on and put the Shelter app in front, then wait for it to connect."""
        if screen.tv is None:
            if screen.client is None:
                raise ConnectionUnavailable(f"{screen.name}: the Shelter app isn't open")
            return
        tv = self._screens.tv_value(screen)
        if tv is None or not tv.on:
            tv = await self._power_on(screen, screen.tv)
        if tv.app != SHELTER_APP or screen.client is None:
            try:
                await self._hub.get(Tv, screen.tv).open(app=SHELTER_APP)
            except OperationFailed:  # it went off, or into standby, since its last report
                await self._power_on(screen, screen.tv)
                await self._hub.get(Tv, screen.tv).open(app=SHELTER_APP)
        try:
            async with asyncio.timeout(self._timeouts.connect):
                await screen.connected.wait()
        except TimeoutError:
            raise OperationTimeout(f"{screen.name}: the Shelter app didn't connect") from None

    async def _power_on(self, screen: Screen, tv_id: str) -> TvState:
        """Wake the TV and wait for it to report itself on (it boots for a while)."""
        await self._hub.get(Tv, tv_id).power(True)
        try:
            async with asyncio.timeout(self._timeouts.connect):
                while (tv := self._screens.tv_value(screen)) is None or not tv.on:
                    await self._tv_changed()
                return tv
        except TimeoutError:
            raise OperationTimeout(f"{screen.name}: the TV didn't turn on") from None

    async def _load(self, screen: Screen, source: EntityInfo, request: StreamRequest) -> None:
        # A stop that just came in (another screen's, as "Play on…" moves it here) reaches
        # the library first, so a resume starts where it stopped.
        await self._settled()
        proxy = self._hub.get(StreamSource, source.id, timeout=self._timeouts.stream)
        stream = await proxy.stream(request)
        if isinstance(stream, UrlStream):
            routes = f"/c/{self._connection}/stream/{source.id}"
            loaded = Loaded(source.id, file_stream(stream, routes), request)
        else:
            live = LiveStream(stream_source=source.id, title=source.name)
            loaded = Loaded(source.id, live, None)
        await self._send(screen, loaded)

    async def _send(self, screen: Screen, loaded: Loaded) -> None:
        self._screens.load(screen, loaded)
        try:
            play = ScreenPlay(command="play", stream=loaded.stream)
            await self._command(screen, play, self._timeouts.play)
        except BaseException:  # a cancelled play, too
            if screen.loaded is loaded:  # never started: no stop for its library
                screen.loaded = None
                if screen.client is not None:
                    self._screens.show(screen, "idle")
            raise

    async def _reload(self, screen: Screen, **change: str) -> None:
        """A change only the source can make (a transcode's audio, a burned-in subtitle):
        a new stream from where playback is now."""
        loaded = self._playing(screen)
        stream = self._a_file(screen)
        if loaded.request is None:
            raise InvalidArguments(f"{screen.name} plays a stream it cannot ask for again")
        position = self._screens.value(screen).position_now(time.time())
        keep = {"audio_track": stream.audio_track, "subtitle": stream.subtitle or SUBTITLES_OFF}
        update = {"start": position or 0.0, **keep, **change}
        source = self._source(loaded.source)
        await self._load(screen, source, loaded.request.model_copy(update=update))

    def _playing(self, screen: Screen) -> Loaded:
        if screen.loaded is None:
            raise InvalidArguments(f"nothing is playing on {screen.name}")
        return screen.loaded

    def _a_file(self, screen: Screen) -> FileStream:
        stream = self._playing(screen).stream
        if isinstance(stream, LiveStream):
            raise InvalidArguments(f"{screen.name} shows a live picture: no seek, no tracks")
        return stream

    async def _command(
        self,
        screen: Screen,
        request: ScreenCommand,
        timeout: float | None = None,  # noqa: ASYNC109
    ) -> None:
        client = screen.client
        if client is None:
            raise ConnectionUnavailable(f"{screen.name}: the Shelter app isn't open")
        wait = timeout or self._timeouts.command
        body = await client.request(self._channel, request.model_dump(mode="json"), timeout=wait)
        try:
            reply = ScreenReply.model_validate(body)
        except ValidationError:
            raise OperationFailed(f"{screen.name} answered {body!r}") from None
        if reply.error:
            raise OperationFailed(f"{screen.name}: {reply.error}")
