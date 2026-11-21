"""Media values: items, pages, streams, and the `media_player` and `media_source` types."""

import time
from dataclasses import dataclass
from typing import Annotated, Literal, cast

from pydantic import Field, model_validator

from shelter_core.entities import EntityType, Ref
from shelter_core.errors import InvalidArguments
from shelter_core.values import Percent, Timestamp, Value, with_volume

ItemId = Annotated[
    str,
    Field(
        max_length=500,
        description="'<source entity id>:<native id>', from media.browse or media.search",
    ),
]
Cursor = Annotated[str, Field(max_length=500, description="A result's `next`")]

MediaKind = Literal[
    "movie",
    "series",
    "season",
    "episode",
    "video",
    "folder",
    "collection",
    "album",
    "track",
    "playlist",
    "artist",
    "podcast",
]


class MediaItem(Value):
    """Something in a media source: playable (a movie, a track), browsable (a series, a
    playlist), or both (an album)."""

    id: str = Field(description="'<source entity id>:<native id>'; pass to media.play/browse")
    source: str = Field(description="Source entity id")
    kind: MediaKind
    title: str
    subtitle: str | None = Field(default=None, description="Year, artist, 'S1 E3', …")
    image: str | None = Field(default=None, description="Artwork ref for the image proxy")
    duration: float | None = Field(default=None, description="Seconds")
    playable: bool = True
    browsable: bool = False
    resume: float | None = Field(default=None, description="Seconds to resume from, if started")
    played: bool = False


class MediaPage(Value):
    """One page of a browse or search result."""

    source: str
    node: str | None = Field(default=None, description="Item id browsed; None for the root")
    title: str | None = None
    items: tuple[MediaItem, ...]
    next: str | None = Field(default=None, description="Cursor for the next page, if any")


class MediaTrack(Value):
    """An audio or subtitle track of what's playing."""

    id: str
    label: str
    language: str | None = None


PlayerState = Literal["off", "idle", "buffering", "playing", "paused"]

_MAX_TRACKS = 20


class MediaPlayer(
    EntityType,
    contract=True,
    # `stream`: plays streams resolved from any source (the Shelter app on a TV); without
    # it, a player plays only its own plugin's items (a Spotify Connect device).
    capabilities={
        "play",
        "pause",
        "stop",
        "seek",
        "volume",
        "mute",
        "next_previous",
        "tracks",
        "stream",
    },
):
    state: PlayerState
    item: MediaItem | None = None
    title: str | None = Field(default=None, description="The item's title; set from `item`")
    # Position at `position_at`. While playing, clients advance it themselves.
    position: float | None = None
    position_at: Timestamp | None = None
    duration: float | None = None
    volume: Percent | None = None
    muted: bool | None = None
    audio_tracks: tuple[MediaTrack, ...] = ()
    audio_track: str | None = None
    subtitles: tuple[MediaTrack, ...] = ()
    subtitle: str | None = Field(default=None, description="Subtitle track shown; None for off")
    session: str | None = Field(default=None, description="Source's playback session, opaque")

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

    def describe(self) -> str:
        parts = [self.state]
        if self.item and self.state not in ("off", "idle"):
            title = self.item.title + (f" ({self.item.subtitle})" if self.item.subtitle else "")
            parts[0] = f'{self.state} "{title}" [{self.item.kind}, id {self.item.id}]'
            if (position := self.position_now(time.time())) is not None:
                at = _clock(position)
                parts.append(f"at {at} of {_clock(self.duration)}" if self.duration else f"at {at}")
            if self.subtitles:
                shown = self.subtitle or "none"
                parts.append(f"subtitle tracks {_tracks(self.subtitles)}, showing {shown}")
            if len(self.audio_tracks) > 1:
                playing = self.audio_track or "unknown"
                parts.append(f"audio tracks {_tracks(self.audio_tracks)}, playing {playing}")
        return ", ".join(with_volume(parts, self.volume, self.muted))


def _clock(seconds: float) -> str:
    s = int(seconds)
    return f"{s // 3600}:{s % 3600 // 60:02}:{s % 60:02}" if s >= 3600 else f"{s // 60}:{s % 60:02}"


def _tracks(tracks: tuple[MediaTrack, ...]) -> str:
    """`[id "label" (language); …]`: the ids are what media.select_track takes."""
    out: list[str] = []
    for t in tracks[:_MAX_TRACKS]:
        known = t.language and t.language not in ("und", "unknown")
        out.append(f'{t.id} "{t.label}"' + (f" ({t.language})" if known else ""))
    more = f", and {len(tracks) - _MAX_TRACKS} more" if len(tracks) > _MAX_TRACKS else ""
    return "[" + "; ".join(out) + more + "]"


class MediaSource(EntityType, contract=True, capabilities={"browse", "search", "stream"}):
    server: str | None = Field(default=None, description="What it's connected to, for display")

    def describe(self) -> str:
        return f"connected to {self.server}" if self.server else "ready"


# -- streams ----------------------------------------------------------------------


class PlayerProfile(Value):
    """What a stream player can decode, so the source can pick direct play or a transcode."""

    name: str
    containers: tuple[str, ...] = Field(description="mp4, mkv, webm, ts, …")
    video_codecs: tuple[str, ...] = Field(description="h264, hevc, vp9, av1")
    audio_codecs: tuple[str, ...] = Field(description="aac, mp3, opus, ac3, eac3, …")
    max_audio_channels: int = 6
    hls: bool = True
    max_width: int = 1920
    max_height: int = 1080
    subtitle_formats: tuple[str, ...] = ("vtt",)


SUBTITLES_OFF = "off"


class StreamRequest(Value):
    item: str = Field(description="Item id")
    profile: PlayerProfile
    start: float | None = Field(default=None, description="Seconds; None resumes if possible")
    audio_track: str | None = Field(default=None, description="None: the source's default")
    subtitle: str | None = Field(
        default=None, description=f"None: the source's default; {SUBTITLES_OFF!r}: none"
    )


class SubtitleTrack(MediaTrack):
    url: str | None = Field(default=None, description="External WebVTT; None if burned in")


class Stream(Value):
    """How a stream player plays an item. `kind` leaves room for WebRTC (screen casting)."""

    kind: Literal["url"] = "url"
    item: MediaItem | None = Field(default=None, description="What's playing, for display")
    url: str
    mime: str | None = Field(default=None, description="e.g. video/mp4")
    start: float = 0.0
    duration: float | None = None
    audio_tracks: tuple[MediaTrack, ...] = ()
    audio_track: str | None = None
    subtitles: tuple[SubtitleTrack, ...] = ()
    subtitle: str | None = None
    transcoded: bool = Field(
        default=False, description="Encoded for this player: another audio track needs a reload"
    )
    session: str | None = Field(default=None, description="Source's playback session, opaque")


@dataclass(frozen=True, slots=True)
class Image:
    data: bytes
    content_type: str


# -- item ids ---------------------------------------------------------------------


def item_id(source: Ref[MediaSource], native_id: str) -> str:
    return f"{source.id}:{native_id}"


def split_item_id(item: str) -> tuple[str, str]:
    """`jellyfin.library:abc` -> ("jellyfin.library", "abc"). Native ids may contain colons
    (Spotify URIs); entity ids never do."""
    source, sep, native = item.partition(":")
    if not sep or not source or not native:
        raise InvalidArguments(f"{item!r} is not a media item id")
    return source, native


def offset_cursor(cursor: str | None) -> int:
    """The offset a numeric paging cursor stands for; None is the first page."""
    if cursor is None:
        return 0
    if not cursor.isdigit():
        raise InvalidArguments(f"bad cursor {cursor!r}")
    return int(cursor)
