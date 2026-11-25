"""The screens: one per TV, each shown by the client at the TV's address, and one per web
client."""

import logging
import time
from collections.abc import Awaitable, Callable

from pydantic import JsonValue
from shelter_core import ChannelClient, Connection, EntityState, Hub, StateChanged
from shelter_media import MediaTrack, Playback, PlayerState
from shelter_media.tv import Tv, TvState

from shelter_media_plugin.screen.addresses import client_id, ip, resolve, screen_id
from shelter_media_plugin.screen.entity import FEATURES, ScreenPlayer
from shelter_media_plugin.screen.messages import FileStream, Hello, LiveStream, Report
from shelter_media_plugin.screen.records import Loaded, Progress, Screen
from shelter_media_plugin.settings import MediaSettings


class Screens:
    """The service's job queue orders channel events and TV changes; operations call `load`,
    `finish` and `show` directly. `progress` queues a report for a library; `player` makes
    the entity of a screen; `later` queues a job after a delay."""

    def __init__(
        self,
        connection: Connection[MediaSettings],
        *,
        channel: str,
        progress: Callable[[Progress], None],
        player: Callable[[Screen], ScreenPlayer],
        later: Callable[[float, Callable[[], Awaitable[None]]], None],
        web_grace: float,
    ) -> None:
        self._connection = connection
        self._hub: Hub = connection.hub
        self._log: logging.Logger = connection.log
        self._channel = channel
        self._progress = progress
        self._player = player
        self._later = later
        self._web_grace = web_grace
        self._screens: dict[str, Screen] = {}
        self._entities: dict[str, ScreenPlayer] = {}
        # Clients at no TV's address: a TV may still appear, or report its address later.
        self._strangers: dict[ChannelClient, Hello] = {}

    def value(self, screen: Screen) -> PlayerState:
        return self._entities[screen.local_id].state

    def update(self, screen: Screen, **changes: object) -> None:
        self._entities[screen.local_id].update(**changes)

    def tv_value(self, screen: Screen) -> TvState | None:
        state = self._hub.state(screen.tv) if screen.tv else None
        if state is None or state.status != "live" or not isinstance(state.value, TvState):
            return None
        return state.value

    # -- one screen per TV ------------------------------------------------------------

    def sync(self) -> None:
        """A screen for every TV, none for a TV that is gone."""
        tvs = {tv.id: tv for tv in self._hub.entities(Tv)}
        plugin_of = {
            connection: plugin.id
            for plugin in self._hub.catalog.plugins()
            for connection in plugin.connections
        }
        for tv in tvs.values():
            local_id = screen_id(tv, plugin_of.get(tv.connection))
            screen = self._screens.get(local_id)
            if screen is not None and screen.tv != tv.id:  # a client's own screen had the id
                self._drop(screen)
                screen = None
            if screen is None:
                self._add(Screen(local_id, tv.name, tv.id))
            elif screen.name != tv.name:
                screen.name = tv.name
                self._rename(screen)
        for screen in list(self._screens.values()):
            if screen.tv is not None and screen.tv not in tvs:
                self._drop(screen)

    def tv_changed(self, change: StateChanged) -> bool:
        """Follow a TV's volume. True when its address may have changed."""
        new = change.new
        tv = new.value if isinstance(new.value, TvState) and new.status == "live" else None
        for screen in self._screens.values():
            if screen.tv == change.entity and screen.client is not None and tv is not None:
                self._entities[screen.local_id].update(volume=tv.volume, muted=tv.muted)
        return _address(change.old) != _address(new)

    async def retry(self) -> None:
        for client, hello in list(self._strangers.items()):
            if hello.kind == "web":  # a TV took its screen's id: never a TV's itself
                self._attach(self._own(client.name), client, hello)
                continue
            screen = await self._tv_at(client.address)
            if screen is None and self._connection.settings.allow_any_screen:
                screen = self._own(client.name)
            if screen is not None and screen.client is None:
                self._attach(screen, client, hello)

    def _add(self, screen: Screen) -> None:
        self._screens[screen.local_id] = screen
        self._entities[screen.local_id] = self._connection.add(self._player(screen))
        self._off(screen)

    def _rename(self, screen: Screen) -> None:
        """An entity's name is fixed: a new entity for the screen, as it is now."""
        shown = self._entities[screen.local_id].state
        self._connection.remove(screen.local_id)
        self._entities[screen.local_id] = self._connection.add(self._player(screen))
        self._entities[screen.local_id].state = shown

    def _drop(self, screen: Screen) -> None:
        if screen.client is not None:
            screen.client.send(self._channel, {"player": None})
            self._strangers[screen.client] = screen.hello
            screen.client = None
        self.finish(screen)
        del self._screens[screen.local_id]
        del self._entities[screen.local_id]
        self._connection.remove(screen.local_id)

    async def _tv_at(self, address: str | None) -> Screen | None:
        peer = ip(address)
        if peer is None:
            return None
        for screen in list(self._screens.values()):
            if screen.tv is not None and peer in await resolve(self._tv_address(screen)):
                return screen
        return None

    def _tv_address(self, screen: Screen) -> str | None:
        return _address(self._hub.state(screen.tv)) if screen.tv else None

    # -- clients ----------------------------------------------------------------------

    async def hello(self, client: ChannelClient, hello: Hello) -> None:
        if hello.kind == "web":
            self._attach(self._own(client.name), client, hello)
            return
        screen = await self._tv_at(client.address)
        if screen is None and self._connection.settings.allow_any_screen:
            screen = self._own(client.name)
        if screen is None:
            self._strangers[client] = hello
            tvs = ", ".join(
                f"{s.tv} at {self._tv_address(s) or 'no known address'}"
                for s in self._screens.values()
                if s.tv
            )
            self._log.warning(
                "client %s at %s wants to be a screen, but no TV is at that address (TVs: %s)",
                client.name,
                client.address,
                tvs or "none",
            )
            client.send(self._channel, {"player": None})
            return
        self._attach(screen, client, hello)

    async def report(self, client: ChannelClient, report: Report) -> None:
        screen = self._by_client(client)
        if screen is None:
            return
        if report.error:
            self._log.warning("%s: %s", screen.name, report.error)
        if report.state == "idle":
            self.finish(screen, report.position)
            self.show(screen, "idle")
            return
        loaded = screen.loaded
        if loaded is None:
            return  # a late report from something already stopped
        entity = self._entities[screen.local_id]
        if isinstance(loaded.stream, LiveStream):  # no position, no progress
            entity.update(state=report.state)
            return
        changes: dict[str, object] = {"state": report.state}
        if report.position is not None:
            changes["position_at"] = time.time()
        for key in ("position", "duration", "audio_track", "subtitle"):
            if (field := getattr(report, key)) is not None:
                changes[key] = field
        entity.update(**changes)
        item = loaded.request.item if loaded.request else None
        if item is not None and report.state != "buffering" and report.position is not None:
            session = loaded.stream.session
            self._progress(Progress(loaded.source, item, report.position, report.state, session))

    async def closed(self, client: ChannelClient) -> None:
        self._strangers.pop(client, None)
        if (screen := self._by_client(client)) is not None:
            self.finish(screen)
            self._off(screen)
            if screen.web:
                # Kept through a reload; a closed tab must not stay in the pickers.
                screen.left += 1
                left = screen.left
                self._later(self._web_grace, lambda: self._forget(screen, left))
            await self.retry()  # a client it displaced takes it back

    async def _forget(self, screen: Screen, left: int) -> None:
        back = screen.client is not None or screen.left != left
        if not back and self._screens.get(screen.local_id) is screen:
            self._drop(screen)

    def _attach(self, screen: Screen, client: ChannelClient, hello: Hello) -> None:
        self._strangers.pop(client, None)
        if screen.client is not None and screen.client is not client:
            screen.client.send(self._channel, {"player": None})
            self._strangers[screen.client] = screen.hello
        entity_id = self._entities[screen.local_id].id
        if screen.client is not client:
            self._log.info("client %s (%s) is %s", client.name, client.id, entity_id)
        self.finish(screen)  # a fresh page plays nothing
        screen.client, screen.hello = client, hello
        self.show(screen, "idle")
        screen.connected.set()
        client.send(self._channel, {"player": entity_id})

    def _own(self, name: str) -> Screen:
        """A web client's or, with `allow_any_screen`, any client's: a screen named after the
        client; `_2`, `_3`… while one is taken."""
        base = local_id = client_id(name)
        n = 1
        while (taken := self._screens.get(local_id)) is not None and (
            taken.tv is not None or taken.client is not None
        ):
            n += 1
            local_id = f"{base}_{n}"
        if local_id not in self._screens:
            self._add(Screen(local_id, name, None))
        return self._screens[local_id]

    def _off(self, screen: Screen) -> None:
        screen.client = None
        screen.connected.clear()
        entity = self._entities[screen.local_id]
        if screen.tv is not None:  # it can be woken, so it is a player one can pick
            entity.state = PlayerState(state="off", features=FEATURES)
        else:
            entity.offline()

    def _by_client(self, client: ChannelClient) -> Screen | None:
        return next((s for s in self._screens.values() if s.client is client), None)

    # -- what plays -------------------------------------------------------------------

    def load(self, screen: Screen, loaded: Loaded) -> None:
        self.finish(screen)
        screen.loaded = loaded
        if isinstance(loaded.stream, FileStream):
            self.show(screen, "buffering", position=loaded.stream.start, position_at=time.time())
        else:
            self.show(screen, "buffering")

    def finish(self, screen: Screen, position: float | None = None) -> None:
        """Forget what plays and tell its library it stopped."""
        loaded = screen.loaded
        item = loaded.request.item if loaded and loaded.request else None
        if loaded is not None and isinstance(loaded.stream, FileStream) and item is not None:
            if position is None:
                position = self.value(screen).position_now(time.time())
            stopped = Progress(
                loaded.source, item, position or 0.0, "stopped", loaded.stream.session
            )
            self._progress(stopped)
        screen.loaded = None

    def show(self, screen: Screen, state: Playback, **fields: JsonValue) -> None:
        """Set the whole state: `state` and `fields`, what is loaded and the TV's volume."""
        value: dict[str, object] = {"state": state, "features": FEATURES}
        if (tv := self.tv_value(screen)) is not None:
            value |= {"volume": tv.volume, "muted": tv.muted}
        stream = screen.loaded.stream if screen.loaded else None
        if isinstance(stream, LiveStream):
            value |= {"stream_source": stream.stream_source, "title": stream.title}
        elif stream is not None:
            subtitles = [
                MediaTrack(id=t.id, label=t.label, language=t.language) for t in stream.subtitles
            ]
            value |= {
                "item": stream.item,
                "duration": stream.duration,
                "audio_tracks": stream.audio_tracks,
                "audio_track": stream.audio_track,
                "subtitles": subtitles,
                "subtitle": stream.subtitle,
                "session": stream.session,
            }
        self._entities[screen.local_id].state = PlayerState.model_validate(value | fields)


def _address(state: EntityState | None) -> str | None:
    tv = state.value if state is not None else None
    return tv.address if isinstance(tv, TvState) else None
