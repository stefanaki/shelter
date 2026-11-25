"""The screens of the media connection (§7.2): its `screen` channel, the TVs it follows, and
the queues that order their events and carry progress to the libraries."""

import asyncio
from collections.abc import Awaitable, Callable

from pydantic import ValidationError
from shelter_core import (
    Body,
    ChannelClient,
    Connection,
    EntityAdded,
    EntityRemoved,
    ShelterError,
    StateChanged,
    describe_error,
)
from shelter_core.hub import Change
from shelter_media import Library
from shelter_media.tv import Tv

from shelter_media_plugin.screen.clients import Clients
from shelter_media_plugin.screen.entity import ScreenPlayer
from shelter_media_plugin.screen.messages import (
    CHANNEL,
    ScreenAssignment,
    ScreenHello,
    ScreenReport,
)
from shelter_media_plugin.screen.playing import Playing, ScreenTimeouts
from shelter_media_plugin.screen.records import Progress, Screen
from shelter_media_plugin.screen.screens import Screens
from shelter_media_plugin.settings import MediaSettings

type Job = Callable[[], Awaitable[None]]


class ScreenService:
    """Built in the connection's `start`, since it handles the channel from then on."""

    def __init__(self, connection: Connection[MediaSettings], timeouts: ScreenTimeouts) -> None:
        self._connection = connection
        self._log = connection.log
        # Channel events and TV changes, handled one at a time in order.
        self._jobs = asyncio.Queue[Job]()
        # Kept apart, so a slow library never holds up the player.
        self._reports = asyncio.Queue[Progress]()
        # Replaced on each TV change, so every waiter wakes.
        self._tv_change = asyncio.Event()
        self._channel = channel = connection.channel(CHANNEL, self)
        self._screens = Screens(connection, progress=self._reports.put_nowait, player=self._player)
        self._clients = Clients(
            connection,
            self._screens,
            channel=channel,
            later=self._later,
            web_grace=timeouts.web_grace,
        )
        self._playing = Playing(
            screens=self._screens,
            hub=connection.hub,
            connection=connection.id,
            channel=channel,
            timeouts=timeouts,
            settled=self._settled,
            tv_changed=self._next_tv_change,
        )

    def start(self) -> None:
        self._connection.hub.watch(self._tv_changed, type=Tv)
        self._clients.sync()
        self._connection.spawn(self._run_jobs())
        self._connection.spawn(self._send_progress())

    def _player(self, screen: Screen) -> ScreenPlayer:
        return ScreenPlayer(screen, self._playing)

    # -- the channel ------------------------------------------------------------------

    def opened(self, client: ChannelClient, hello: Body) -> None:
        try:
            parsed = ScreenHello.model_validate(hello)
        except ValidationError as err:
            self._log.warning("bad screen hello from %s: %s", client.name, err)
            client.send(self._channel, ScreenAssignment(player=None).model_dump(mode="json"))
            return
        self._jobs.put_nowait(lambda: self._clients.hello(client, parsed))

    def message(self, client: ChannelClient, msg: Body) -> None:
        try:
            report = ScreenReport.model_validate(msg)
        except ValidationError as err:
            self._log.warning("bad screen report from %s: %s", client.name, err)
            return
        self._jobs.put_nowait(lambda: self._screens.report(client, report))

    def closed(self, client: ChannelClient) -> None:
        self._jobs.put_nowait(lambda: self._clients.closed(client))

    # -- the TVs ----------------------------------------------------------------------

    def _tv_changed(self, change: Change) -> None:
        match change:
            case EntityAdded() | EntityRemoved():
                self._jobs.put_nowait(self._resync)
            case StateChanged():
                self._tv_change.set()
                self._tv_change = asyncio.Event()
                if self._screens.tv_changed(change):
                    self._jobs.put_nowait(self._clients.retry)
            case _:
                pass

    async def _next_tv_change(self) -> None:
        await self._tv_change.wait()

    async def _resync(self) -> None:
        self._clients.sync()
        await self._clients.retry()

    # -- the queues -------------------------------------------------------------------

    def _later(self, delay: float, job: Job) -> None:
        self._connection.spawn(self._after(delay, job))

    async def _after(self, delay: float, job: Job) -> None:
        await asyncio.sleep(delay)
        self._jobs.put_nowait(job)

    async def _settled(self) -> None:
        await self._jobs.join()
        await self._reports.join()

    async def _run_jobs(self) -> None:
        while True:
            job = await self._jobs.get()
            try:
                await job()
            except Exception:
                self._log.exception("a screen event failed")
            finally:
                self._jobs.task_done()

    async def _send_progress(self) -> None:
        while True:
            p = await self._reports.get()
            try:
                library = self._connection.hub.get(Library, p.source)
                await library.progress(p.item, p.position, p.state, p.session)
            except ShelterError as err:  # a lost report must never break playback
                self._log.warning("progress for %s failed: %s", p.item, describe_error(err))
            finally:
                self._reports.task_done()
