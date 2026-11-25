"""Other Spotify Connect devices (a phone) as players, driven through the Web API.

The device list and what plays are polled. A device found once stays a player: its local
id is kept in the connection's store, so the entity outlives a restart. While Spotify does
not list the device, its player is offline.
"""

import math
import re
import time
from collections.abc import Callable, Iterable

from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import Store
from shelter_media import PlayerState

from shelter_spotify.driver import REPEATS
from shelter_spotify.items import Items, in_context
from shelter_spotify.models import Device, Devices, Playback
from shelter_spotify.settings import LOCAL_ID
from shelter_spotify.webapi import WebApi

POLL = 5.0  # seconds: what plays, while it plays on a web player
DEVICES_POLL = 15.0  # the device list, while a web player is listed
IDLE_POLL = 30.0  # the device list, while none is
STORE_KEY = "web_players"
_KNOWN = TypeAdapter(dict[str, str])

# A new player, by its local id and its device's name.
type Added = Callable[[str, str], None]
# A player's state; None while Spotify does not list its device.
type Shown = Callable[[str, PlayerState | None], None]


def _local_id(name: str, taken: Iterable[str]) -> str:
    used = set(taken)
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "device"
    base = base if base[0].isalpha() else f"device_{base}"
    local_id, n = base, 1
    while local_id in used:
        n += 1
        local_id = f"{base}_{n}"
    return local_id


class WebPlayers:
    """The connection's web players. `added` hears of each player once, before its first
    state; `shown` of each state. `reserved` are local ids they may not take (the library,
    the Soloists); `not_web` are device names that are never web players."""

    def __init__(
        self,
        api: WebApi,
        store: Store,
        items: Items,
        *,
        added: Added,
        shown: Shown,
        reserved: Iterable[str],
        not_web: Iterable[str],
    ) -> None:
        self._api = api
        self._store = store
        self._added = added
        self._shown_to = shown
        self._items = items
        self._reserved = set(reserved)
        self._not_web = {n.casefold() for n in not_web}
        self._names: dict[str, str] = {}  # local id: its device's name
        self._listed: dict[str, Device] = {}  # local id: its device as last listed
        self._shown: dict[str, PlayerState] = {}
        self._playing_on: str | None = None
        self._last_devices = -math.inf

    async def restore(self) -> None:
        """The players found before, except those that now clash with a Soloist."""
        stored = await self._store.get(STORE_KEY)
        try:
            remembered = _KNOWN.validate_python(stored or {})
        except ValidationError:
            remembered = {}
        kept = {
            local_id: name
            for local_id, name in remembered.items()
            if re.match(LOCAL_ID, local_id)
            and local_id not in self._reserved
            and name.casefold() not in self._not_web
        }
        if kept != remembered:
            await self._save(kept)
        for local_id, name in kept.items():
            self._add(local_id, name)

    async def forget(self) -> None:
        await self._store.delete(STORE_KEY)

    def device_id(self, local_id: str) -> str | None:
        """Its Spotify device id while Spotify lists it."""
        device = self._listed.get(local_id)
        return device.id if device else None

    def volume(self, local_id: str) -> int | None:
        shown = self._shown.get(local_id)
        return shown.volume if shown else None

    def show_volume(self, local_id: str, level: int) -> None:
        """Polling does not confirm a volume change: show the level just set."""
        shown = self._shown.get(local_id)
        if shown is not None:
            self._show(local_id, shown.model_copy(update={"volume": level}))

    async def poll(self) -> None:
        if self._api.problem is not None or self._api.rate_limited_until > time.monotonic():
            return
        since = time.monotonic() - self._last_devices
        if since >= (DEVICES_POLL if self._listed else IDLE_POLL):
            await self.refresh()
        elif self._playing_on is not None:
            await self.refresh_playback()

    async def refresh(self) -> None:
        """The device list and what plays: every web player's value."""
        self._last_devices = time.monotonic()
        listed = await self._api.get(Devices, "/me/player/devices")
        playback = await self._api.find(Playback, "/me/player")
        seen: dict[str, Device] = {}
        for device in listed.devices:
            if device.id and device.name.casefold() not in self._not_web:
                seen[await self._player_for(device.name)] = device
        self._listed = seen
        self._playing_on = None
        for local_id in self._names:
            device = seen.get(local_id)
            if device is None:
                self._shown.pop(local_id, None)
                self._shown_to(local_id, None)
            else:
                self._show_device(local_id, device, playback)

    async def refresh_playback(self) -> Playback | None:
        """Only what plays (one request): the player it plays on, and the one it left."""
        playback = await self._api.find(Playback, "/me/player")
        current = playback.device if playback else None
        on = next(
            (i for i, d in self._listed.items() if current and d.id == current.id),
            None,
        )
        left = self._playing_on
        self._playing_on = None
        if left is not None and left != on and left in self._listed:
            self._show(left, PlayerState(state="idle", volume=self.volume(left)))
        if on is not None and current is not None:
            self._show_device(on, current, playback)
        return playback

    def _show_device(self, local_id: str, device: Device, playback: Playback | None) -> None:
        if (
            playback is None
            or playback.item is None
            or playback.device is None
            or playback.device.id != device.id
        ):
            self._show(local_id, PlayerState(state="idle", volume=device.volume_percent))
            return
        track = playback.item
        context = playback.context.uri if playback.context else None
        item = self._items.track(track, in_context(context, track.uri))
        value = PlayerState(
            state="playing" if playback.is_playing else "paused",
            item=item,
            position=(playback.progress_ms or 0) / 1000,
            position_at=time.time(),
            duration=item.duration,
            volume=playback.device.volume_percent,
            shuffle=playback.shuffle_state,
            repeat=REPEATS.get(playback.repeat_state or ""),
        )
        shown = self._shown.get(local_id)
        if not playback.is_playing and shown is not None:
            # Paused where it was: an unchanged value, so clients hear nothing new.
            same = value.model_copy(update={"position_at": shown.position_at})
            if same == shown:
                value = shown
        self._show(local_id, value)
        self._playing_on = local_id

    def _show(self, local_id: str, value: PlayerState) -> None:
        self._shown[local_id] = value
        self._shown_to(local_id, value)

    async def _player_for(self, name: str) -> str:
        """The local id of the player for a device of this name; a new one if none."""
        for local_id, known in self._names.items():
            if known.casefold() == name.casefold():
                return local_id
        local_id = _local_id(name, [*self._names, *self._reserved])
        self._add(local_id, name)
        await self._save(self._names)
        return local_id

    def _add(self, local_id: str, name: str) -> None:
        self._names[local_id] = name
        self._added(local_id, name)

    async def _save(self, names: dict[str, str]) -> None:
        value: dict[str, JsonValue] = dict(names)
        await self._store.set(STORE_KEY, value)
