"""The screen connection: the Shelter app on each TV as a `media_player` (§6.3).

Playing means: turn the TV on, put the Shelter app in front, wait for it on the `screen`
channel, get a stream from the item's source and send it. The app's reports become the
player's state and go on to the source as progress.
"""

import asyncio
import time
from typing import ClassVar

from pydantic import JsonValue, ValidationError
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    EntityState,
    InvalidArguments,
    OperationFailed,
    OperationTimeout,
    PermissionDenied,
    Ref,
    Scope,
    Settings,
    ShelterError,
    action,
    describe_error,
    media,
)
from shelter_core.media import SUBTITLES_OFF, MediaPlayer, Stream, StreamRequest
from shelter_core.tv import Television
from shelter_core.video import Video

from shelter.screen.channel import Handler, Job
from shelter.screen.messages import CHANNEL, Reply
from shelter.screen.players import Player, Progress
from shelter.screen.screens import Screens

SHELTER_APP = "org.shelter.tv"  # the launcher's webOS app id


class ScreenSettings(Settings):
    # Any client may be a screen, not only the app on a TV: for the TV app in a browser.
    allow_any: bool = False


class Screen(Connection[ScreenSettings], media.Player):
    connect_timeout: ClassVar[float] = 60.0  # TV on, app launched, page loaded, socket open
    play_timeout: ClassVar[float] = 45.0  # the app answers once the video plays or fails
    command_timeout: ClassVar[float] = 8.0  # under the operations' own 10 s
    play_deadline: ClassVar[float] = 85.0
    web_grace: ClassVar[float] = 30.0  # a web player outlives its client this long: a reload

    def __init__(self, scope: Scope, settings: ScreenSettings) -> None:
        super().__init__(scope, settings)
        # Channel events and topology changes, handled one at a time in order.
        self._jobs = asyncio.Queue[Job]()
        # Kept apart, so a slow source never holds up the player.
        self._reports = asyncio.Queue[Progress]()
        # Replaced on each TV change, so every waiter wakes.
        self._tv_change = asyncio.Event()
        self._screens = Screens(
            connection=self.id,
            hub=self.hub,
            entities=self.entities,
            log=self.log,
            allow_any=settings.allow_any,
            progress=self._reports.put_nowait,
            later=self._later,
            web_grace=self.web_grace,
        )

    async def start(self) -> None:
        self.clients.register(CHANNEL, Handler(self._screens, self._jobs.put_nowait, self.log))
        self.hub.on_entities(self._topology_changed)
        self.hub.on_change(self._tv_changed, type=Television)
        self._screens.sync()
        self.spawn(self._run_jobs())
        self.spawn(self._send_progress())

    def _topology_changed(self, connection: str) -> None:
        if connection != self.id:
            self._jobs.put_nowait(self._resync)

    async def _resync(self) -> None:
        self._screens.sync()
        await self._screens.retry()

    def _tv_changed(self, entity_id: str, old: EntityState | None, new: EntityState) -> None:
        self._tv_change.set()
        self._tv_change = asyncio.Event()
        if self._screens.tv_changed(entity_id, old, new):
            self._jobs.put_nowait(self._screens.retry)

    def _later(self, delay: float, job: Job) -> None:
        self.spawn(self._after(delay, job))

    async def _after(self, delay: float, job: Job) -> None:
        await asyncio.sleep(delay)
        self._jobs.put_nowait(job)

    async def _run_jobs(self) -> None:
        while True:
            job = await self._jobs.get()
            try:
                await job()
            except Exception:
                self.log.exception("a screen event failed")
            finally:
                self._jobs.task_done()

    async def _send_progress(self) -> None:
        while True:
            p = await self._reports.get()
            try:
                await self.hub.progress(p.item, p.position, p.state, p.session)
            except ShelterError as err:  # a lost report must never break playback
                self.log.warning("progress for %s failed: %s", p.item, describe_error(err))
            finally:
                self._reports.task_done()

    # -- media.Player -----------------------------------------------------------------

    async def play(self, player: Ref[MediaPlayer], item: media.ItemId, resume: bool = True) -> None:
        screen = self._screens.player(player.local_id)
        # Before the operation's own 90 s, so the step that lapsed is the error.
        try:
            async with asyncio.timeout(self.play_deadline):
                await self._bring_up(screen)
                start = None if resume else 0.0
                await self._load(
                    screen, StreamRequest(item=item, profile=screen.profile, start=start)
                )
        except TimeoutError:
            raise OperationTimeout(f"{screen.name} didn't start playing in time") from None

    @action(
        "Show a camera's live picture (a video entity) on a screen player, as media.play "
        "plays an item: the TV turns on by itself. Stop it with media.control.",
        guests=True,
        timeout=90,
    )
    async def watch(self, player: Ref[MediaPlayer], video: Ref[Video]) -> None:
        screen = self._screens.player(player.local_id)
        self._may_show(screen, video)  # before the TV turns on, when the app is known
        try:
            async with asyncio.timeout(self.play_deadline):
                await self._bring_up(screen)
                self._may_show(screen, video)
                stream = Stream(
                    kind="live",
                    url=f"/api/video/{video.id}/mse",
                    video=video.id,
                    title=video.entity.name,
                )
                await self._send(screen, stream, None)
        except TimeoutError:
            raise OperationTimeout(f"{screen.name} didn't start showing in time") from None

    def _may_show(self, screen: Player, video: Ref[Video]) -> None:
        # The app watches with its own token, so the video route checks the TV.
        client = screen.client
        if client is not None and client.role == "guest" and not video.entity.guests:
            raise PermissionDenied(
                f"{screen.name} is paired as a guest: it shows only what guests see"
            )

    async def control(self, player: Ref[MediaPlayer], command: media.Command) -> None:
        screen = self._screens.player(player.local_id)
        if command in ("next", "previous"):
            raise InvalidArguments(f"{screen.name} plays one item at a time")
        self._playing(screen)
        if command == "toggle":
            value = self._screens.value(screen)
            playing = value is not None and value.state in ("playing", "buffering")
            command = "pause" if playing else "play"
        await self._command(screen, {"command": "resume" if command == "play" else command})

    async def seek(self, player: Ref[MediaPlayer], position: media.Position) -> None:
        screen = self._screens.player(player.local_id)
        self._an_item(screen)
        await self._command(screen, {"command": "seek", "position": position})

    async def volume(
        self, player: Ref[MediaPlayer], level: int | None = None, muted: bool | None = None
    ) -> None:
        screen = self._screens.player(player.local_id)
        handle = self.entities[screen.local_id]
        if screen.tv is None:
            await self._command(screen, {"command": "volume", "level": level, "muted": muted})
            changes = {"volume": level, "muted": muted}
            handle.update(**{k: v for k, v in changes.items() if v is not None})
            return
        # The TV's own volume: what its remote changes too.
        if level is not None:
            await self.hub.run("tv.remote", {"tv": screen.tv, "volume": level})
        if muted is not None:
            await self.hub.run(
                "tv.remote", {"tv": screen.tv, "command": "mute" if muted else "unmute"}
            )
        tv = self._screens.tv_value(screen)
        handle.update(
            volume=level if level is not None or tv is None else tv.volume,
            muted=muted if muted is not None or tv is None else tv.muted,
        )

    async def select_track(
        self, player: Ref[MediaPlayer], kind: media.TrackKind, track: media.Track | None = None
    ) -> None:
        screen = self._screens.player(player.local_id)
        stream = self._an_item(screen)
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
        await self._command(screen, {"command": "select_track", "kind": kind, "track": track})
        field = "audio_track" if kind == "audio" else "subtitle"
        if screen.stream is stream:
            screen.stream = stream.model_copy(update={field: track})
            self.entities[screen.local_id].update(**{field: track})

    # -- playing ----------------------------------------------------------------------

    async def _bring_up(self, screen: Player) -> None:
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
                await self.hub.run("tv.open", {"tv": screen.tv, "app": SHELTER_APP})
            except OperationFailed:  # it went off, or into standby, since its last report
                await self._power_on(screen, screen.tv)
                await self.hub.run("tv.open", {"tv": screen.tv, "app": SHELTER_APP})
        try:
            async with asyncio.timeout(self.connect_timeout):
                await screen.connected.wait()
        except TimeoutError:
            raise OperationTimeout(f"{screen.name}: the Shelter app didn't connect") from None

    async def _power_on(self, screen: Player, tv_id: str) -> Television:
        """Wake the TV and wait for it to report itself on (it boots for a while)."""
        await self.hub.run("tv.power", {"tv": tv_id, "on": True})
        try:
            async with asyncio.timeout(self.connect_timeout):
                while (tv := self._screens.tv_value(screen)) is None or not tv.on:
                    await self._tv_change.wait()
                return tv
        except TimeoutError:
            raise OperationTimeout(f"{screen.name}: the TV didn't turn on") from None

    async def _load(self, screen: Player, request: StreamRequest) -> None:
        # A stop that just came in (another screen's, as "Play on…" moves it here) reaches
        # the source first, so a resume starts where it stopped.
        await self._jobs.join()
        await self._reports.join()
        await self._send(screen, await self.hub.stream(request), request)

    async def _send(self, screen: Player, stream: Stream, request: StreamRequest | None) -> None:
        """Play `stream`; `request` is what a source made it from, None for a live picture."""
        self._screens.load(screen, stream, request)
        try:
            body: dict[str, JsonValue] = {
                "command": "play",
                "stream": stream.model_dump(mode="json"),
            }
            await self._command(screen, body, self.play_timeout)
        except BaseException:  # a cancelled play, too
            if screen.stream is stream:  # never started: no stop for its source
                screen.stream, screen.request = None, None
                if screen.client is not None:
                    self._screens.show(screen, "idle")
            raise

    async def _reload(self, screen: Player, **change: str) -> None:
        """A change only the source can make (a transcode's audio, a burned-in subtitle):
        a new stream from where playback is now."""
        stream, request = screen.stream, screen.request
        assert stream is not None and request is not None
        value = self._screens.value(screen)
        position = value.position_now(time.time()) if value else None
        keep = {"audio_track": stream.audio_track, "subtitle": stream.subtitle or SUBTITLES_OFF}
        update = {"start": position or 0.0, **keep, **change}
        await self._load(screen, request.model_copy(update=update))

    def _playing(self, screen: Player) -> Stream:
        if screen.stream is None:
            raise InvalidArguments(f"nothing is playing on {screen.name}")
        return screen.stream

    def _an_item(self, screen: Player) -> Stream:
        stream = self._playing(screen)
        if stream.kind == "live":
            raise InvalidArguments(f"{screen.name} shows a live picture: no seek, no tracks")
        return stream

    async def _command(
        self,
        screen: Player,
        msg: dict[str, JsonValue],
        timeout: float | None = None,  # noqa: ASYNC109
    ) -> None:
        client = screen.client
        if client is None:
            raise ConnectionUnavailable(f"{screen.name}: the Shelter app isn't open")
        body = await client.request(CHANNEL, msg, timeout=timeout or self.command_timeout)
        try:
            reply = Reply.model_validate(body)
        except ValidationError:
            raise OperationFailed(f"{screen.name} answered {body!r}") from None
        if reply.error:
            raise OperationFailed(f"{screen.name}: {reply.error}")
