"""The player entity of a screen. Its operations act on the screen's record through
`Controls`, so a renamed TV gets a new entity for the same screen."""

from typing import Protocol

from shelter_core import Caller, Percent
from shelter_media import (
    Command,
    Playable,
    Player,
    PlayerFeatures,
    PlayerState,
    Position,
    Track,
    TrackKind,
)

from shelter_media_plugin.screen.records import Screen

# What a screen does besides play and pause, for the player's controls.
FEATURES = PlayerFeatures(streams=True, seek=True, stop=True)


class Controls(Protocol):
    async def play(self, screen: Screen, item: Playable, caller: Caller, resume: bool) -> None: ...
    async def control(self, screen: Screen, command: Command) -> None: ...
    async def seek(self, screen: Screen, position: Position) -> None: ...
    async def volume(self, screen: Screen, level: Percent | None, muted: bool | None) -> None: ...
    async def select_track(self, screen: Screen, kind: TrackKind, track: Track | None) -> None: ...


class ScreenPlayer(Player[PlayerState], package="media", type_name="screen"):
    """The Shelter app on a TV, or the shell in a browser. Guests may play on it."""

    def __init__(self, screen: Screen, controls: Controls) -> None:
        super().__init__(screen.local_id, name=screen.name, guests=True)
        self._screen = screen
        self._controls = controls

    async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None:
        await self._controls.play(self._screen, item, caller, resume)

    async def control(self, command: Command) -> None:
        await self._controls.control(self._screen, command)

    async def seek(self, position: Position) -> None:
        await self._controls.seek(self._screen, position)

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None:
        await self._controls.volume(self._screen, level, muted)

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None:
        await self._controls.select_track(self._screen, kind, track)
