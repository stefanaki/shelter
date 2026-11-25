"""A player: what plays an item or a stream source (a TV's screen, a Spotify device)."""

from abc import abstractmethod
from typing import Annotated, Literal, cast

from pydantic import Field, model_validator
from shelter_core import (
    Caller,
    Entity,
    InvalidArguments,
    Percent,
    State,
    Timestamp,
    Value,
    action,
)
from typing_extensions import TypeVar

from shelter_media.items import MediaItem, MediaTrack, Playable

Playback = Literal["off", "idle", "buffering", "playing", "paused"]
# `context`: the album or playlist that is playing.
Repeat = Literal["off", "context", "track"]
Command = Literal["play", "pause", "toggle", "stop", "next", "previous"]
TrackKind = Literal["audio", "subtitle"]
Track = Annotated[str, Field(max_length=100)]
Position = Annotated[float, Field(ge=0)]


class PlayerFeatures(Value):
    """What a player can do. A value of its own, so it stays out of the state's summary."""

    seek: bool = Field(default=False, description="Its seek works")
    skip: bool = Field(default=False, description="Its control takes next and previous")
    stop: bool = Field(default=False, description="Its control takes stop")
    streams: bool = Field(
        default=False,
        description="It plays from any stream source (a screen); else only its own "
        "connection's items",
    )
    spectrum: bool = Field(
        default=False,
        description="Its sound is the topic of its entity id on its connection's spectrum channel",
    )


class PlayerState(State):
    state: Playback
    item: MediaItem | None = None
    title: str | None = Field(
        default=None,
        description="The item's title, set from `item`; or the name of the stream source shown",
    )
    # Position at `position_at`. While playing, clients advance it themselves.
    position: float | None = None
    position_at: Timestamp | None = None
    duration: float | None = None
    volume: Percent | None = Field(default=None, description="None: no volume to set")
    muted: bool | None = Field(default=None, description="None: no mute")
    audio_tracks: tuple[MediaTrack, ...] = ()
    audio_track: str | None = None
    subtitles: tuple[MediaTrack, ...] = ()
    subtitle: str | None = Field(default=None, description="Subtitle track shown; None for off")
    session: str | None = Field(default=None, description="Source's playback session, opaque")
    stream_source: str | None = Field(
        default=None,
        description="The stream source entity shown, when the player plays a source and not "
        "an item",
    )
    shuffle: bool | None = Field(default=None, description="None: the player has no shuffle")
    repeat: Repeat | None = Field(default=None, description="None: the player has no repeat")
    features: PlayerFeatures = PlayerFeatures()

    @model_validator(mode="before")
    @classmethod
    def _title_of_item(cls, data: object) -> object:
        # A flat copy of the item's title, for the agent's snapshot and state triggers.
        if not isinstance(data, dict):
            return data
        fields = cast(dict[str, object], data)
        item = fields.get("item")
        if isinstance(item, MediaItem):
            title: object = item.title
        elif isinstance(item, dict):
            title = cast(dict[str, object], item).get("title")
        elif fields.get("stream_source") is not None:
            title = fields.get("title")
        else:
            title = None
        return {**fields, "title": title}

    def position_now(self, at: float) -> float | None:
        """The position at `at`, advanced from `position_at` while playing."""
        if self.position is None:
            return None
        position = self.position
        if self.state == "playing" and self.position_at is not None:
            position += max(0.0, at - self.position_at)
        return min(position, self.duration) if self.duration else position


# A default, so the interface named alone (`hub.get(Player, …)`) has its own state model.
PlayerS = TypeVar("PlayerS", bound=PlayerState, default=PlayerState)


class Player(Entity[PlayerS]):
    """A player that plays its own connection's items (a Spotify device), or, with
    `features.streams`, anything a stream source gives (the screen of a TV)."""

    @action(
        "Play a media item (an id from media.library.browse or search), or show a stream "
        "source such as a camera (its entity id), on a player. Movies and episodes resume "
        "where they were left unless `resume` is false. A player that is off (e.g. the TV) "
        "is turned on first.",
        guests=True,
        timeout=90,
    )
    @abstractmethod
    async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None:
        """`caller`: who asks. A player that shows another connection's source checks that
        `caller` may see it (§4.4)."""

    @action("Pause, resume, stop, or skip to the next or previous track on a player.", guests=True)
    @abstractmethod
    async def control(self, command: Command) -> None: ...

    @action("Jump to a position (seconds) in what is playing.", guests=True)
    @abstractmethod
    async def seek(self, position: Position) -> None: ...

    @action(
        "Set a player's volume (0-100) and/or mute it. Only the given fields change.",
        guests=True,
    )
    @abstractmethod
    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None: ...

    @action(
        "Choose the audio or subtitle track of what is playing (ids from the player's state). "
        "For subtitles, no track turns them off.",
        guests=True,
    )
    @abstractmethod
    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None: ...

    @action("Turn shuffle on or off on a player whose state has `shuffle`.", guests=True)
    async def shuffle(self, on: bool) -> None:
        raise InvalidArguments(f"{self.name} has no shuffle")

    @action(
        "Repeat nothing, the whole album or playlist (context), or the track, on a player "
        "whose state has `repeat`.",
        guests=True,
    )
    async def repeat(self, mode: Repeat) -> None:
        raise InvalidArguments(f"{self.name} has no repeat")
