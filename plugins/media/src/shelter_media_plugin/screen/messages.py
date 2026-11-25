"""The `screen` channel's messages (§7.2), both ways, and what a screen is told to play.
Typegen writes them into `@shelter/media`, which the shell's player and the TV app read."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel
from shelter_core import Percent, Value
from shelter_media import Position, Track, TrackKind, UrlStream

from shelter_media_plugin.screen.profiles import ProfileName

CHANNEL = "screen"


class _Message(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")


# The media connection sends every field, so a screen reads none as missing.
_ALL_SENT = ConfigDict(json_schema_serialization_defaults_required=True)


class _ToScreen(_Message):
    model_config = _ALL_SENT


# -- from a screen --------------------------------------------------------------------


class ScreenHello(_Message):
    profile: ProfileName = "webos22"
    # `web`: the shell on a phone or a laptop, always a player of its own.
    kind: Literal["tv", "web"] = "tv"


class ScreenReport(_Message):
    """Where the screen is. `idle`: nothing loaded, after an end, a stop or an error."""

    state: Literal["idle", "buffering", "playing", "paused"]
    position: Position | None = None
    duration: Position | None = None
    audio_track: Track | None = None
    subtitle: Track | None = None
    error: str | None = None


class ScreenReply(_Message):
    """The answer to a request, sent with the request's id as the channel message's `reply`."""

    error: str | None = None


# -- to a screen ----------------------------------------------------------------------


class ScreenAssignment(_ToScreen):
    """The player entity the screen is; null while it is none."""

    player: str | None


class FileStream(UrlStream):
    """A `UrlStream` whose URLs are the media connection's `stream/` routes."""

    model_config = _ALL_SENT

    kind: Literal["url"] = "url"


class LiveStream(Value):
    """A stream source's live picture, which the screen plays through the `live/` routes."""

    model_config = _ALL_SENT

    kind: Literal["live"] = "live"
    stream_source: str
    title: str


class ScreenPlay(_ToScreen):
    command: Literal["play"]
    stream: Annotated[FileStream | LiveStream, Field(discriminator="kind")]


class ScreenControl(_ToScreen):
    command: Literal["pause", "resume", "stop"]


class ScreenSeek(_ToScreen):
    command: Literal["seek"]
    position: Position


class ScreenVolume(_ToScreen):
    command: Literal["volume"]
    level: Percent | None = None
    muted: bool | None = None


class ScreenSelectTrack(_ToScreen):
    command: Literal["select_track"]
    kind: TrackKind
    track: Track | None


type ScreenCommand = ScreenPlay | ScreenControl | ScreenSeek | ScreenVolume | ScreenSelectTrack


class ScreenRequest(RootModel[Annotated[ScreenCommand, Field(discriminator="command")]]):
    """What the media connection asks of a screen, as a request: the screen replies to each."""


MODELS: list[type[BaseModel]] = [
    ScreenHello,
    ScreenReport,
    ScreenReply,
    ScreenAssignment,
    ScreenRequest,
]


def file_stream(stream: UrlStream, routes: str) -> FileStream:
    """`stream` with each of its relay paths under `routes`, its source's `stream/` route."""
    subtitles = [
        track.model_copy(update={"url": None if track.url is None else f"{routes}/{track.url}"})
        for track in stream.subtitles
    ]
    return FileStream.model_validate(
        {**dict(stream), "url": f"{routes}/{stream.url}", "subtitles": subtitles}
    )
