"""Soloist players: Spotify's headless Connect player, one process per player, driven over
its local socket (soloist.py) and confirmed by its events.

The socket cannot start a playlist or album at one of its tracks, nor play an artist:
those go through the Web API to the Soloist's Connect device.
"""

import asyncio
import os
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, JsonValue
from shelter_core import ConnectionUnavailable
from shelter_core.media import MediaItem, MediaPlayer, PlayerState, Repeat

from shelter_spotify.driver import (
    LOCAL_ID,
    REPEATS,
    RESTART_AFTER,
    SEEK_SLACK_MS,
    Command,
    Now,
)
from shelter_spotify.items import Items, image_ref, in_context
from shelter_spotify.models import Devices
from shelter_spotify.soloist import SoloistClient
from shelter_spotify.soloist_state import Item, SoloistState
from shelter_spotify.webapi import WebApi

EXIT_EXPIRED = 10
FATAL_EXITS = {EXIT_EXPIRED: "Soloist's build expired: install a new one"}
RESTART_SECONDS = 10.0
KEY_ENV = "SOLOIST_API_KEY"
# Soloist takes its API key only as an argument: a shell puts it there from the
# environment, so the key stays out of the unit's command line.
LAUNCH = 'exec "$0" "$@" --api-key "$' + KEY_ENV + '"'
CONFIRM = 3.0  # seconds to wait for a Soloist's events to show a change
QUICK_CONFIRM = 1.5
SETTLE = 0.5  # Spotify takes a moment to list a device it was just told of
SHOWN_STATES: dict[str, PlayerState] = {
    "playing": "playing",
    "paused": "paused",
    "buffering": "buffering",
}
QUEUE = 50  # entries asked for; Soloist's own broadcasts carry 10


class SoloistPlayer(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(
        pattern=LOCAL_ID,
        description="Local ID: pc gives the player spotify.pc",
        examples=["pc"],
    )
    name: str = Field(
        min_length=1, max_length=64, description="Its name in Spotify", examples=["PC"]
    )
    data_dir: Path | None = Field(
        default=None,
        title="Data folder",
        description="Where it keeps its login. Default: Soloist's own "
        "(~/.local/share/soloist) for the first player, ~/.local/share/soloist-<id> after",
    )
    pipewire_device: str | None = Field(
        default=None,
        title="PipeWire node",
        description="Where it plays. Default: the default output",
    )


def _xdg(variable: str, fallback: str) -> Path:
    found = os.environ.get(variable)
    return Path(found) if found else Path.home() / fallback


def data_dir(player: SoloistPlayer, *, first: bool) -> Path:
    """The first player uses Soloist's own data dir, so one paired before keeps its login."""
    if player.data_dir is not None:
        return player.data_dir.expanduser()
    base = _xdg("XDG_DATA_HOME", ".local/share") / "soloist"
    return base if first else base.with_name(f"soloist-{player.id}")


def argv(binary: Path, player: SoloistPlayer, data: Path, *, first: bool) -> list[str]:
    """The player's command; its API key comes from `KEY_ENV`."""
    out = ["/bin/sh", "-c", LAUNCH, str(binary.expanduser())]
    out += ["--device-name", player.name, "--data-dir", str(data), "--ws", "127.0.0.1:0"]
    if not first:  # the first keeps Soloist's default cache
        out += ["--cache-dir", str(_xdg("XDG_CACHE_HOME", ".cache") / f"soloist-{player.id}")]
    if player.pipewire_device:
        out += ["--pipewire-device", player.pipewire_device]
    return out


def unpaired(name: str) -> str:
    return f"pair it once: pick '{name}' in the Spotify app on your phone"


def player_value(state: SoloistState, items: Items) -> MediaPlayer | None:
    """The player's value, or None while it cannot be used (not running, not paired)."""
    if not state.connected or state.logged_in is False:
        return None
    shown = SHOWN_STATES.get(state.status)
    if not state.is_active or shown is None or state.item is None:
        return MediaPlayer(state="idle", volume=state.volume)
    item = state.item
    return MediaPlayer(
        state=shown,
        item=media_item(items, item, state.context),
        position=state.position_ms / 1000,
        position_at=state.timestamp_ms / 1000,
        duration=item.duration,
        volume=state.volume,
        shuffle=state.options.shuffle,
        repeat=REPEATS.get(state.options.repeat),
    )


def media_item(items: Items, item: Item, context: str | None) -> MediaItem:
    """A track or an episode as Soloist describes it; `context` is what it plays in."""
    kind = "episode" if item.entity_type == "episode" else "track"
    parent = item.parent
    return items.make(
        in_context(context, item.uri),
        kind,
        item.name,
        subtitle=item.creators or (parent.name if parent else "") or None,
        image=image_ref(item.cover),
        duration=item.duration,
    )


class SoloistDriver:
    """One Soloist player, as the playback operations drive it (a `Driver`). Each command
    waits until the player's events show the change, or gives up quietly after a moment."""

    def __init__(self, name: str, client: SoloistClient, api: WebApi, items: Items) -> None:
        self.name = name
        self.client = client
        self._api = api
        self._items = items

    def _live(self) -> SoloistClient:
        """Its socket, when it can take commands."""
        client = self.client
        if not client.state.connected:
            why = client.last_error or "starting"
            raise ConnectionUnavailable(f"{self.name} isn't running ({why})")
        if client.state.logged_in is False:
            raise ConnectionUnavailable(unpaired(self.name))
        return client

    async def now(self) -> Now:
        state = self._live().state
        return Now(state.playing, state.item_uri, state.position_now(), state.volume)

    async def play(self, native: str, context: str | None, track: str | None) -> None:
        client = self._live()
        if context is not None or native.startswith("spotify:artist:"):
            device = await self._device()
            if device is not None:
                body: dict[str, JsonValue] = {"context_uri": context or native}
                if track is not None:
                    body["offset"] = {"uri": track}
                await self._api.send("PUT", "/me/player/play", {"device_id": device}, body)
            elif track is not None:  # Spotify does not list it: at least the track itself
                await client.command("play", uri=track)
            else:
                raise ConnectionUnavailable(
                    f"Spotify doesn't list {self.name}; try again in a moment"
                )
        else:
            await client.command("play", uri=native)
        await client.wait_for(
            lambda st: st.playing and (track is None or st.item_uri == track), CONFIRM
        )

    async def _device(self) -> str | None:
        """Its Connect device id, from the Web API's device list."""
        for attempt in range(2):
            listed = await self._api.get(Devices, "/me/player/devices")
            for device in listed.devices:
                if device.id and device.name.casefold() == self.name.casefold():
                    return device.id
            if attempt == 0:  # an inactive one may be missing from the list
                await self._live().command("activate")
                await asyncio.sleep(SETTLE)
        return None

    async def control(self, command: Command, now: Now) -> None:
        client = self._live()
        uri = now.uri
        if command == "previous":
            await client.command("skip_prev")
            await client.wait_for(
                lambda st: st.item_uri != uri or st.position_now() < RESTART_AFTER, CONFIRM
            )
        elif command == "next":
            await client.command("skip_next")
            await client.wait_for(lambda st: st.item_uri != uri, CONFIRM)
        elif command == "play":
            if now.playing:
                return
            if not client.state.is_active:
                await client.command("activate")
            await client.command("play")
            await client.wait_for(lambda st: st.playing, CONFIRM)
        elif now.playing:  # pause or stop
            await client.command("pause")
            await client.wait_for(lambda st: not st.sounding, CONFIRM)

    async def seek(self, ms: float) -> None:
        client = self._live()
        await client.command("seek", position_ms=int(ms))
        await client.wait_for(
            lambda st: abs(st.position_now() * 1000 - ms) < SEEK_SLACK_MS, CONFIRM
        )

    async def volume(self, level: int) -> None:
        client = self._live()
        await client.command("set_volume", volume=level)
        await client.wait_for(lambda st: st.volume == level, QUICK_CONFIRM)

    async def shuffle(self, on: bool) -> None:
        client = self._live()
        await client.command("set_shuffle", enabled=on)
        await client.wait_for(lambda st: st.options.shuffle == on, QUICK_CONFIRM)

    async def repeat(self, mode: Repeat) -> None:
        client = self._live()
        # The socket sets repeat with two switches; the one turned off goes first.
        if mode == "track":
            await client.command("set_repeat_context", enabled=False)
            await client.command("set_repeat_track", enabled=True)
        else:
            await client.command("set_repeat_track", enabled=False)
            await client.command("set_repeat_context", enabled=mode == "context")
        await client.wait_for(lambda st: st.options.repeat == mode, QUICK_CONFIRM)

    async def add_to_queue(self, uri: str) -> None:
        await self._live().command("add_to_queue", uri=uri)

    async def queue(self) -> tuple[MediaItem, ...]:
        client = self._live()
        if not client.state.is_active or client.state.item is None:
            return ()
        answer = await client.ask("get_queue", "queue_changed", limit=QUEUE)
        # A track from the context plays on in it; one queued by hand plays alone.
        context = client.state.context
        return tuple(
            media_item(self._items, e.item, context if e.source == "context" else None)
            for e in answer.upcoming or ()
            if e.item is not None and e.item.uri
        )

    async def activate(self) -> None:
        client = self._live()
        await client.command("activate")
        await client.wait_for(lambda st: st.is_active, QUICK_CONFIRM)
