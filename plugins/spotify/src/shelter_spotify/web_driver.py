"""A web player driven through the Web API: the `Driver` of web_players.py's players."""

import asyncio
from collections.abc import Callable

from pydantic import JsonValue
from shelter_core import ConnectionUnavailable, InvalidArguments, ShelterError
from shelter_core.media import MediaItem, Repeat

from shelter_spotify.driver import SEEK_SLACK_MS, Command, Now
from shelter_spotify.items import Items
from shelter_spotify.models import Playback, Queue
from shelter_spotify.web_players import WebPlayers
from shelter_spotify.webapi import WebApi

CONFIRM_TRIES = 5  # after a command, re-read what plays until Spotify shows the change
SETTLE = 0.5  # Spotify takes a moment to show a change


class WebDriver:
    """A web player, as the playback operations drive it (a `Driver`). Spotify shows a
    change after a moment, so a command re-reads what plays until it shows."""

    def __init__(
        self, local_id: str, name: str, players: WebPlayers, api: WebApi, items: Items
    ) -> None:
        self.local_id = local_id
        self.name = name
        self._players = players
        self._api = api
        self._items = items

    def _device(self) -> str:
        """Its Spotify device id as last listed."""
        device = self._players.device_id(self.local_id)
        if device is None:
            raise ConnectionUnavailable(f"Spotify isn't running on {self.name}")
        return device

    async def _found(self) -> str:
        """Its Spotify device id, listing the devices again when it has none."""
        if self._players.device_id(self.local_id) is None:
            await self._players.refresh()
        return self._device()

    async def _confirm(self, done: Callable[[Playback | None], bool]) -> None:
        """Wait until the change shows, or give up and leave it to polling."""
        for _ in range(CONFIRM_TRIES):
            await asyncio.sleep(SETTLE)
            try:
                if done(await self._players.refresh_playback()):
                    return
            except ShelterError:
                return

    async def now(self) -> Now:
        device = await self._found()
        playback = await self._api.find(Playback, "/me/player")
        if playback is None or playback.device is None or playback.device.id != device:
            await self._players.refresh()  # is its app still there?
            self._device()
            # Nothing plays on it; "play" resumes the account's playback here.
            return Now(False, None, 0.0, self._players.volume(self.local_id))
        return Now(
            playback.is_playing,
            playback.item.uri if playback.item else None,
            (playback.progress_ms or 0) / 1000,
            playback.device.volume_percent,
        )

    async def play(self, native: str, context: str | None, track: str | None) -> None:
        device = await self._found()
        body: dict[str, JsonValue]
        if context is not None:
            body = {"context_uri": context, "offset": {"uri": track}}
        elif native.startswith("spotify:track:"):
            body = {"uris": [native]}
        else:
            body = {"context_uri": native}
        await self._api.send("PUT", "/me/player/play", {"device_id": device}, body)
        await self._confirm(
            lambda pb: (
                pb is not None
                and pb.is_playing
                and pb.device is not None
                and pb.device.id == device
                and (track is None or (pb.item is not None and pb.item.uri == track))
            )
        )

    async def control(self, command: Command, now: Now) -> None:
        device = self._device()
        uri = now.uri
        if command == "previous":
            try:
                await self._api.send("POST", "/me/player/previous", {"device_id": device})
            except InvalidArguments:  # the first track: nothing before it
                return await self.seek(0)
            return await self._confirm(lambda pb: _uri(pb) != uri)
        if command == "next":
            await self._api.send("POST", "/me/player/next", {"device_id": device})
            return await self._confirm(lambda pb: _uri(pb) != uri)
        playing = command == "play"
        if playing == now.playing:
            return
        path = "/me/player/play" if playing else "/me/player/pause"
        await self._api.send("PUT", path, {"device_id": device})
        await self._confirm(lambda pb: pb is not None and pb.is_playing == playing)

    async def seek(self, ms: float) -> None:
        device = self._device()
        params = {"position_ms": int(ms), "device_id": device}
        await self._api.send("PUT", "/me/player/seek", params)
        await self._confirm(
            lambda pb: pb is not None and abs((pb.progress_ms or 0) - ms) < SEEK_SLACK_MS
        )

    async def volume(self, level: int) -> None:
        device = self._device()
        await self._api.send(
            "PUT", "/me/player/volume", {"volume_percent": level, "device_id": device}
        )
        self._players.show_volume(self.local_id, level)

    async def shuffle(self, on: bool) -> None:
        device = self._device()
        await self._api.send(
            "PUT", "/me/player/shuffle", {"state": str(on).lower(), "device_id": device}
        )
        await self._confirm(lambda pb: pb is not None and pb.shuffle_state == on)

    async def repeat(self, mode: Repeat) -> None:
        params = {"state": mode, "device_id": self._device()}
        await self._api.send("PUT", "/me/player/repeat", params)
        await self._confirm(lambda pb: pb is not None and pb.repeat_state == mode)

    async def add_to_queue(self, uri: str) -> None:
        await self._api.send("POST", "/me/player/queue", {"uri": uri, "device_id": self._device()})

    async def queue(self) -> tuple[MediaItem, ...]:
        # The Web API has one queue, the account's: it is this player's only while it plays here.
        if (await self.now()).uri is None:
            return ()
        found = await self._api.get(Queue, "/me/player/queue")
        tracks = [t for t in found.queue if t is not None and t.uri.startswith("spotify:track:")]
        # The Web API does not say which entries come from the context: each plays alone.
        return tuple(self._items.track(t) for t in tracks)

    async def activate(self) -> None:
        device = await self._found()
        await self._api.send("PUT", "/me/player", None, {"device_ids": [device], "play": False})


def _uri(playback: Playback | None) -> str | None:
    return playback.item.uri if playback and playback.item else None
