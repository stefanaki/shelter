"""A library: a stream source whose items people browse and search (Jellyfin, Spotify)."""

from abc import abstractmethod
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Annotated, Literal

from pydantic import Field
from shelter_core import InvalidArguments, NotFound, State, query

from shelter_media.detail import MediaDetail, MediaSection
from shelter_media.items import Cursor, ItemId, MediaKind, MediaPage
from shelter_media.stream_source import StreamSource

SearchText = Annotated[str, Field(min_length=1, max_length=200)]
SearchKinds = Annotated[tuple[MediaKind, ...], Field(max_length=20)]
# `title` runs A to Z; the others newest or highest first.
MediaSort = Literal["title", "added", "released", "rating"]
PlayState = Literal["playing", "paused", "stopped"]


class LibraryState(State):
    server: str | None = Field(default=None, description="What it is connected to, for display")
    streams: bool = Field(
        default=False,
        description="Its items play on any player that plays streams; else only on its own "
        "connection's players",
    )


@dataclass(frozen=True, slots=True)
class Image:
    data: bytes
    content_type: str


@dataclass(frozen=True, slots=True)
class Relayed:
    """A library's answer for a stream URL, passed on to the player as it is read. `close`
    ends the upstream response; the caller calls it once, however the body ends."""

    status: int
    headers: dict[str, str]
    body: AsyncIterator[bytes]
    close: Callable[[], Awaitable[None]]


class Library[S: LibraryState](StreamSource[S]):
    @query(
        "List what is in a media library. Without a node: the top level (e.g. 'Continue "
        "watching', 'Movies', 'Your playlists'). With a node (the id of a browsable item from "
        "an earlier result): its contents. Pass `cursor` from a result's `next` to get more. "
        "`sort` orders a library or folder: by title A to Z, or newest added, newest released "
        "or highest rated first; `reverse` runs the sort the other way (Z to A, oldest "
        "first), or with no sort the library's own order; `unwatched` lists only what was not "
        "watched. A library refuses them where it cannot sort or filter: at the top level, on "
        "a shelf, or everywhere. A result's `total` is the items in the whole list, when the "
        "library knows it.",
        guests=True,
        agent=True,
        timeout=20,
    )
    @abstractmethod
    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage: ...

    @query(
        "Search a media library by title, artist or name. Returns items to play or browse. "
        "`kinds` (e.g. ['movie'] or ['track', 'album']) limits it to those kinds of item; "
        "without it, every kind the library has.",
        guests=True,
        agent=True,
        timeout=20,
    )
    @abstractmethod
    async def search(
        self,
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage: ...

    @query(
        "Details of a media item (an id from media.library.browse or search): overview, "
        "year, genres, rating, people, and its seasons, episodes or tracks, or an artist's "
        "top tracks and albums.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def detail(self, item: ItemId) -> MediaDetail:
        raise InvalidArguments(f"{self.name} has no detail view")

    @query(
        "The shelves of a media library's home: e.g. Continue watching, Next up, Latest.",
        guests=True,
        timeout=20,
    )
    async def home(self) -> tuple[MediaSection, ...]:
        raise InvalidArguments(f"{self.name} has no home view")

    async def image(self, ref: str, width: int | None) -> Image:
        """The artwork `ref` from a `MediaItem.image`, about `width` pixels wide."""
        raise NotFound(f"{self.name} has no images")

    async def relay(self, path: str, query: str, headers: Mapping[str, str]) -> Relayed:
        """The bytes of a URL from a `UrlStream`: its `path`, the raw `query`, and the
        player's `Range`, `If-Range` and `Accept`."""
        raise NotFound(f"{self.name} relays no streams")

    async def progress(
        self, item: ItemId, position: float, state: PlayState, session: str | None
    ) -> None:
        """Where a player is in `item`; `session` is the `UrlStream.session` it plays."""
        return None
