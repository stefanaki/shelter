"""Media values: items, pages, streams, and the `media_player` and `media_source` types."""

from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, Literal, cast

from pydantic import Field, model_validator

from shelter_core.entities import EntityType, Ref
from shelter_core.errors import InvalidArguments
from shelter_core.values import Percent, Timestamp, Value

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
    backdrop: str | None = Field(default=None, description="Wide artwork ref, for a hero")
    duration: float | None = Field(default=None, description="Seconds")
    playable: bool = True
    browsable: bool = False
    resume: float | None = Field(default=None, description="Seconds to resume from, if started")
    played: bool = False
    saved: bool | None = Field(
        default=None, description="In the person's library; None: no library, or not looked up"
    )


class MediaPage(Value):
    """One page of a browse or search result."""

    source: str
    node: str | None = Field(default=None, description="Item id browsed; None for the root")
    title: str | None = None
    items: tuple[MediaItem, ...]
    next: str | None = Field(default=None, description="Cursor for the next page, if any")
    total: int | None = Field(
        default=None, ge=0, description="Items in the whole list; None if the source does not know"
    )


class MediaTrack(Value):
    """An audio or subtitle track of what's playing."""

    id: str
    label: str
    language: str | None = None


PlayerState = Literal["off", "idle", "buffering", "playing", "paused"]
# `context`: the album or playlist that is playing.
Repeat = Literal["off", "context", "track"]


class MediaPlayer(
    EntityType,
    contract=True,
    # `stream`: plays streams resolved from any source (the Shelter app on a TV); without
    # it, a player plays only its own plugin's items (a Spotify Connect device). `spectrum`:
    # its sound is the topic of its id on the `<connection>.spectrum` channel (§5.4).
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
        "spectrum",
    },
):
    state: PlayerState
    item: MediaItem | None = None
    title: str | None = Field(
        default=None, description="The item's title, set from `item`; or the live video's name"
    )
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
    video: str | None = Field(
        default=None, description="The video entity shown live; None while an item plays"
    )
    shuffle: bool | None = Field(default=None, description="None: the player has no shuffle")
    repeat: Repeat | None = Field(default=None, description="None: the player has no repeat")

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
        elif fields.get("video") is not None:  # a live picture has no item: its name stays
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


class MediaSource(EntityType, contract=True, capabilities={"browse", "search", "stream"}):
    server: str | None = Field(default=None, description="What it's connected to, for display")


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
    """How a stream player plays something. `url`: an item from its source. `live`: a `video`
    entity through the hub's `mse` socket (§5.7), with no duration, no seek and no progress."""

    kind: Literal["url", "live"] = "url"
    item: MediaItem | None = Field(default=None, description="What's playing, for display")
    video: str | None = Field(default=None, description="The video entity, for `live`")
    title: str | None = Field(default=None, description="The video's name, for `live`")
    url: str = Field(
        description="A hub path: an item's under `/api/media/<source>/stream/`, a live "
        "video's `mse` socket"
    )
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

    @model_validator(mode="after")
    def _live_names_its_video(self) -> "Stream":
        if self.kind == "live" and self.video is None:
            raise ValueError("a live stream names its video")
        return self


@dataclass(frozen=True, slots=True)
class Relayed:
    """A source's answer for a stream URL, passed on to the player as it is read. `close`
    ends the upstream response; the hub calls it once, however the body ends."""

    status: int
    headers: dict[str, str]
    body: AsyncIterator[bytes]
    close: Callable[[], Awaitable[None]]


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
