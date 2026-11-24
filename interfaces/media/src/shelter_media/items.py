"""What a library holds: items and pages of them, and the ids that name them."""

from typing import Annotated, Literal

from pydantic import Field
from shelter_core import InvalidArguments, Value

ItemId = Annotated[
    str,
    Field(
        max_length=500,
        description="'<library entity id>:<native id>', from media.library.browse or search",
    ),
]
Playable = Annotated[
    str,
    Field(
        max_length=500,
        description="An item id ('<library entity id>:<native id>') or the entity id of a "
        "stream source, such as a camera",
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
    """Something in a library: playable (a movie, a track), browsable (a series, a
    playlist), or both (an album)."""

    id: str = Field(description="'<library entity id>:<native id>'; pass to play or browse")
    source: str = Field(description="Library entity id")
    kind: MediaKind
    title: str
    subtitle: str | None = Field(default=None, description="Year, artist, 'S1 E3', …")
    image: str | None = Field(default=None, description="Artwork ref for the image route")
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
        default=None, ge=0, description="Items in the whole list; None if the library does not know"
    )


class MediaTrack(Value):
    """An audio or subtitle track of what is playing."""

    id: str
    label: str
    language: str | None = None


def item_id(source: str, native_id: str) -> str:
    return f"{source}:{native_id}"


def split_item_id(item: str) -> tuple[str, str]:
    """`jellyfin.library:abc` -> ("jellyfin.library", "abc"). Native ids may contain colons
    (Spotify URIs); entity ids never do."""
    source, separator, native = item.partition(":")
    if not separator or not source or not native:
        raise InvalidArguments(f"{item!r} is not a media item id")
    return source, native


def playable_source(playable: str) -> str:
    """The stream source entity a playable comes from: an item's library, or the source
    itself."""
    if ":" not in playable:
        return playable
    source, _ = split_item_id(playable)
    return source


def offset_cursor(cursor: str | None) -> int:
    """The offset a numeric paging cursor stands for; None is the first page."""
    if cursor is None:
        return 0
    if not cursor.isdigit():
        raise InvalidArguments(f"bad cursor {cursor!r}")
    return int(cursor)
