"""The `screen` channel's messages (§7.2), and what a screen is told to play: `@shelter/media`'s
`PlayerStream` (`interfaces/media/ui/src/stream.ts`), which changes with these models."""

from typing import Literal

from pydantic import BaseModel, ConfigDict
from shelter_core import Value
from shelter_media import Position, Track, UrlStream

from shelter_media_plugin.screen.profiles import ProfileName

CHANNEL = "screen"


class _Message(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")


class Hello(_Message):
    profile: ProfileName = "webos22"
    # `web`: the shell on a phone or a laptop, always a player of its own.
    kind: Literal["tv", "web"] = "tv"


class Report(_Message):
    """Where the screen is. `idle`: nothing loaded, after an end, a stop or an error."""

    state: Literal["idle", "buffering", "playing", "paused"]
    position: Position | None = None
    duration: Position | None = None
    audio_track: Track | None = None
    subtitle: Track | None = None
    error: str | None = None


class Reply(_Message):
    error: str | None = None


class FileStream(UrlStream):
    """A `UrlStream` whose URLs are the media connection's `stream/` routes."""

    kind: Literal["url"] = "url"


class LiveStream(Value):
    """A stream source's live picture, which the screen plays through the `live/` routes."""

    kind: Literal["live"] = "live"
    stream_source: str
    title: str


def file_stream(stream: UrlStream, routes: str) -> FileStream:
    """`stream` with each of its relay paths under `routes`, its source's `stream/` route."""
    subtitles = [
        track.model_copy(update={"url": None if track.url is None else f"{routes}/{track.url}"})
        for track in stream.subtitles
    ]
    return FileStream.model_validate(
        {**dict(stream), "url": f"{routes}/{stream.url}", "subtitles": subtitles}
    )
