"""The screen players: one per TV, each shown by the client at the TV's address."""

import logging
import time
from collections.abc import Awaitable, Callable

from pydantic import JsonValue
from shelter_core import ChannelClient, Entities, EntityState, Hub, InvalidArguments
from shelter_core.media import MediaPlayer, MediaTrack, PlayerState, Stream, StreamRequest
from shelter_core.tv import Television

from shelter.screen.addresses import client_id, ip, resolve, screen_id
from shelter.screen.messages import CHANNEL, Hello, Report
from shelter.screen.players import Player, Progress

CAPABILITIES = ("play", "pause", "stop", "seek", "volume", "mute", "tracks", "stream")


class Screens:
    """The connection's job queue orders channel events and topology changes; operations
    call `load`, `finish` and `show` directly. `progress` queues a report for the source."""

    def __init__(
        self,
        *,
        connection: str,
        hub: Hub,
        entities: Entities,
        log: logging.Logger,
        allow_any: bool,
        progress: Callable[[Progress], None],
        later: Callable[[float, Callable[[], Awaitable[None]]], None],
        web_grace: float,
    ) -> None:
        self._connection = connection
        self._hub = hub
        self._entities = entities
        self._log = log
        self._allow_any = allow_any
        self._progress = progress
        self._later = later
        self._web_grace = web_grace
        self._players: dict[str, Player] = {}
        # Clients at no TV's address: a TV may still appear, or report its address later.
        self._strangers: dict[ChannelClient, Hello] = {}

    def player(self, local_id: str) -> Player:
        player = self._players.get(local_id)
        if player is None:
            raise InvalidArguments(f"no screen {local_id!r}")
        return player

    def value(self, player: Player) -> MediaPlayer | None:
        state = self._hub.state(f"{self._connection}.{player.local_id}")
        return state.value if state and isinstance(state.value, MediaPlayer) else None

    def tv_value(self, player: Player) -> Television | None:
        state = self._hub.state(player.tv) if player.tv else None
        if state is None or state.status != "live" or not isinstance(state.value, Television):
            return None
        return state.value

    # -- one player per TV ------------------------------------------------------------

    def sync(self) -> None:
        """A player for every TV, none for a TV that is gone."""
        tvs = {tv.id: tv for tv in self._hub.entities(Television)}
        for tv in tvs.values():
            player = self._players.get(screen_id(tv))
            if player is not None and player.tv != tv.id:  # a client's own screen had the id
                self._drop(player)
                player = None
            if player is None:
                self._add(Player(screen_id(tv), tv.name, tv.id))
            elif player.name != tv.name:
                player.name = tv.name
                self._register(player)
        for player in list(self._players.values()):
            if player.tv is not None and player.tv not in tvs:
                self._drop(player)

    def tv_changed(self, entity_id: str, old: EntityState | None, new: EntityState) -> bool:
        """Follow a TV's volume. True when its address may have changed."""
        tv = new.value if isinstance(new.value, Television) and new.status == "live" else None
        for player in self._players.values():
            if player.tv == entity_id and player.client is not None and tv is not None:
                self._entities[player.local_id].update(volume=tv.volume, muted=tv.muted)
        return _address(old) != _address(new)

    async def retry(self) -> None:
        for client, hello in list(self._strangers.items()):
            if hello.kind == "web":  # a TV took its player's id: never a TV's itself
                self._attach(self._own(client.name), client, hello)
                continue
            player = await self._tv_at(client.address)
            if player is None and self._allow_any:
                player = self._own(client.name)
            if player is not None and player.client is None:
                self._attach(player, client, hello)

    def _add(self, player: Player) -> None:
        self._players[player.local_id] = player
        self._register(player)
        self._off(player)

    def _register(self, player: Player) -> None:
        # Guests may play on a screen, as on v1.
        self._entities.add(
            player.local_id, MediaPlayer, player.name, capabilities=CAPABILITIES, guests=True
        )

    def _drop(self, player: Player) -> None:
        if player.client is not None:
            player.client.send(CHANNEL, {"player": None})
            self._strangers[player.client] = player.hello
            player.client = None
        self.finish(player)
        del self._players[player.local_id]
        self._entities.remove(player.local_id)

    async def _tv_at(self, address: str | None) -> Player | None:
        peer = ip(address)
        if peer is None:
            return None
        for player in list(self._players.values()):
            if player.tv is not None and peer in await resolve(self._tv_address(player)):
                return player
        return None

    def _tv_address(self, player: Player) -> str | None:
        return _address(self._hub.state(player.tv)) if player.tv else None

    # -- clients ----------------------------------------------------------------------

    async def hello(self, client: ChannelClient, hello: Hello) -> None:
        if hello.kind == "web":
            self._attach(self._own(client.name), client, hello)
            return
        player = await self._tv_at(client.address)
        if player is None and self._allow_any:
            player = self._own(client.name)
        if player is None:
            self._strangers[client] = hello
            tvs = ", ".join(
                f"{p.tv} at {self._tv_address(p) or 'no known address'}"
                for p in self._players.values()
                if p.tv
            )
            self._log.warning(
                "client %s at %s wants to be a screen, but no TV is at that address (TVs: %s)",
                client.name,
                client.address,
                tvs or "none",
            )
            client.send(CHANNEL, {"player": None})
            return
        self._attach(player, client, hello)

    async def report(self, client: ChannelClient, report: Report) -> None:
        player = self._by_client(client)
        if player is None:
            return
        if report.error:
            self._log.warning("%s: %s", player.name, report.error)
        if report.state == "idle":
            self.finish(player, report.position)
            self.show(player, "idle")
            return
        if player.stream is None:
            return  # a late report from something already stopped
        changes: dict[str, object] = {"state": report.state}
        if player.request is None:  # a live picture: no position, no progress
            self._entities[player.local_id].update(**changes)
            return
        if report.position is not None:
            changes["position_at"] = time.time()
        for key in ("position", "duration", "audio_track", "subtitle"):
            if (field := getattr(report, key)) is not None:
                changes[key] = field
        self._entities[player.local_id].update(**changes)
        if report.state != "buffering" and report.position is not None:
            session = player.stream.session
            self._progress(Progress(player.request.item, report.position, report.state, session))

    async def closed(self, client: ChannelClient) -> None:
        self._strangers.pop(client, None)
        if (player := self._by_client(client)) is not None:
            self.finish(player)
            self._off(player)
            if player.web:
                # Kept through a reload; a closed tab must not stay in the pickers.
                player.left += 1
                left = player.left
                self._later(self._web_grace, lambda: self._forget(player, left))
            await self.retry()  # a client it displaced takes it back

    async def _forget(self, player: Player, left: int) -> None:
        back = player.client is not None or player.left != left
        if not back and self._players.get(player.local_id) is player:
            self._drop(player)

    def _attach(self, player: Player, client: ChannelClient, hello: Hello) -> None:
        self._strangers.pop(client, None)
        if player.client is not None and player.client is not client:
            player.client.send(CHANNEL, {"player": None})
            self._strangers[player.client] = player.hello
        entity_id = f"{self._connection}.{player.local_id}"
        if player.client is not client:
            self._log.info("client %s (%s) is %s", client.name, client.id, entity_id)
        self.finish(player)  # a fresh page plays nothing
        player.client, player.hello = client, hello
        self.show(player, "idle")
        player.connected.set()
        client.send(CHANNEL, {"player": entity_id})

    def _own(self, name: str) -> Player:
        """`allow_any`: a player named after the client; `_2`, `_3`… while one is taken."""
        base = local_id = client_id(name)
        n = 1
        while (taken := self._players.get(local_id)) is not None and (
            taken.tv is not None or taken.client is not None
        ):
            n += 1
            local_id = f"{base}_{n}"
        if local_id not in self._players:
            self._players[local_id] = Player(local_id, name, None)
            self._register(self._players[local_id])
        return self._players[local_id]

    def _off(self, player: Player) -> None:
        player.client = None
        player.connected.clear()
        if player.tv is not None:  # it can be woken, so it is a player one can pick
            self._entities[player.local_id].set(MediaPlayer(state="off"))
        else:
            self._entities[player.local_id].offline()

    def _by_client(self, client: ChannelClient) -> Player | None:
        return next((p for p in self._players.values() if p.client is client), None)

    # -- what plays -------------------------------------------------------------------

    def load(self, player: Player, stream: Stream, request: StreamRequest | None) -> None:
        """`request`: what the stream's source made it from; None for a live picture."""
        self.finish(player)
        player.stream, player.request = stream, request
        if request is None:
            self.show(player, "buffering")
        else:
            self.show(player, "buffering", position=stream.start, position_at=time.time())

    def finish(self, player: Player, position: float | None = None) -> None:
        """Forget what plays and tell its source it stopped."""
        if player.stream is not None and player.request is not None:
            if position is None and (value := self.value(player)) is not None:
                position = value.position_now(time.time())
            stopped = Progress(
                player.request.item, position or 0.0, "stopped", player.stream.session
            )
            self._progress(stopped)
        player.stream, player.request = None, None

    def show(self, player: Player, state: PlayerState, **fields: JsonValue) -> None:
        """Set the full value: `state` and `fields`, the loaded stream and the TV's volume."""
        value: dict[str, object] = {"state": state}
        if (tv := self.tv_value(player)) is not None:
            value |= {"volume": tv.volume, "muted": tv.muted}
        if (s := player.stream) is not None and s.kind == "live":
            value |= {"video": s.video, "title": s.title}
        elif s is not None:
            subtitles = [
                MediaTrack(id=t.id, label=t.label, language=t.language) for t in s.subtitles
            ]
            value |= {
                "item": s.item,
                "duration": s.duration,
                "audio_tracks": s.audio_tracks,
                "audio_track": s.audio_track,
                "subtitles": subtitles,
                "subtitle": s.subtitle,
                "session": s.session,
            }
        self._entities[player.local_id].set(MediaPlayer.model_validate(value | fields))


def _address(state: EntityState | None) -> str | None:
    tv = state.value if state is not None else None
    return tv.address if isinstance(tv, Television) else None
