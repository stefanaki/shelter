"""The media contracts: `Player` plays items, `Source` lists and streams them.

    media_source ──media.play(player, item)──► media_player
    (Jellyfin, Spotify)                        (the Shelter app on a TV, a Spotify device)

A player that plays its own catalog (Spotify) handles the item itself; a player that plays
streams (the screen) asks the item's source for a `Stream`.
"""

from typing import Annotated, Literal

from pydantic import Field

from shelter_core.contract import Contract, default
from shelter_core.entities import Ref
from shelter_core.errors import InvalidArguments, NotFound
from shelter_core.media.detail import MediaDetail, MediaSection
from shelter_core.media.values import (
    Cursor,
    Image,
    ItemId,
    MediaKind,
    MediaPage,
    MediaPlayer,
    MediaSource,
    Relayed,
    Repeat,
    Stream,
    StreamRequest,
)
from shelter_core.operations import action, query
from shelter_core.values import Percent

Command = Literal["play", "pause", "toggle", "stop", "next", "previous"]
TrackKind = Literal["audio", "subtitle"]
Track = Annotated[str, Field(max_length=100)]
SearchText = Annotated[str, Field(min_length=1, max_length=200)]
Position = Annotated[float, Field(ge=0)]
PlayState = Literal["playing", "paused", "stopped"]
# `title` runs A to Z; the others newest or highest first.
MediaSort = Literal["title", "added", "released", "rating"]
SearchKinds = Annotated[tuple[MediaKind, ...], Field(max_length=20)]


class Player(Contract, namespace="media", entity_type=MediaPlayer):
    @action(
        "Play a media item (an id from media.browse or media.search) on a player. Movies and "
        "episodes resume where they were left unless `resume` is false. A player that is off "
        "(e.g. the TV) is turned on first.",
        guests=True,
        timeout=90,
    )
    async def play(self, player: Ref[MediaPlayer], item: ItemId, resume: bool = True) -> None: ...

    @action("Pause, resume, stop, or skip to the next or previous track on a player.", guests=True)
    async def control(self, player: Ref[MediaPlayer], command: Command) -> None: ...

    @action("Jump to a position (seconds) in what's playing.", guests=True)
    async def seek(self, player: Ref[MediaPlayer], position: Position) -> None: ...

    @action(
        "Set a player's volume (0-100) and/or mute it. Only the given fields change.",
        guests=True,
    )
    async def volume(
        self, player: Ref[MediaPlayer], level: Percent | None = None, muted: bool | None = None
    ) -> None: ...

    @action(
        "Choose the audio or subtitle track of what's playing (ids from the player's state). "
        "For subtitles, no track turns them off.",
        guests=True,
    )
    async def select_track(
        self, player: Ref[MediaPlayer], kind: TrackKind, track: Track | None = None
    ) -> None: ...

    @default
    @action(
        "Turn shuffle on or off on a player whose state has `shuffle`.",
        guests=True,
    )
    async def shuffle(self, player: Ref[MediaPlayer], on: bool) -> None:
        raise InvalidArguments(f"{player.id} has no shuffle")

    @default
    @action(
        "Repeat nothing, the whole album or playlist (context), or the track, on a player "
        "whose state has `repeat`.",
        guests=True,
    )
    async def repeat(self, player: Ref[MediaPlayer], mode: Repeat) -> None:
        raise InvalidArguments(f"{player.id} has no repeat")


class Source(Contract, namespace="media", entity_type=MediaSource):
    @query(
        "List what's in a media library. Without a node: the top level (e.g. 'Continue "
        "watching', 'Movies', 'Your playlists'). With a node (the id of a browsable item from "
        "an earlier result): its contents. Pass `cursor` from a result's `next` to get more. "
        "`sort` orders a library or folder: by title A to Z, or newest added, newest released "
        "or highest rated first; `reverse` runs the sort the other way (Z to A, oldest "
        "first), or with no sort the source's own order; `unwatched` lists only what was not "
        "watched. A source refuses them where it cannot sort or filter: at the top level, on "
        "a shelf, or everywhere. A result's `total` is "
        "the items in the whole list, when the source knows it.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def browse(
        self,
        source: Ref[MediaSource],
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage: ...

    @query(
        "Search a media library by title, artist or name. Returns items to play or browse. "
        "`kinds` (e.g. ['movie'] or ['track', 'album']) limits it to those kinds of item; "
        "without it, every kind the source has.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def search(
        self,
        source: Ref[MediaSource],
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage: ...

    @default
    @query(
        "Details of a media item (an id from media.browse or media.search): overview, year, "
        "genres, rating, people, and its seasons, episodes or tracks, or an artist's top "
        "tracks and albums.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def detail(self, source: Ref[MediaSource], item: ItemId) -> MediaDetail:
        raise InvalidArguments(f"{source.id} has no detail view")

    @default
    @query(
        "The shelves of a media library's home: e.g. Continue watching, Next up, Latest.",
        guests=True,
        timeout=20,
    )
    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]:
        raise InvalidArguments(f"{source.id} has no home view")

    # Hub-only: the screen and the image and stream routes call these in-process.

    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream:
        """How a stream player plays `request.item`."""
        raise InvalidArguments(f"{source.id} items can't be played as a stream")

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        """The artwork `ref` from a `MediaItem.image`, about `width` pixels wide."""
        raise NotFound(f"{source.id} has no images")

    async def progress(
        self,
        source: Ref[MediaSource],
        item: ItemId,
        position: float,
        state: PlayState,
        session: str | None,
    ) -> None:
        """Where a stream player is in `item`; `session` is the `Stream.session` it plays."""

    async def relay(
        self, source: Ref[MediaSource], path: str, query: str, headers: dict[str, str]
    ) -> Relayed:
        """The bytes of a URL from a `Stream`: `path` after `/api/media/<source>/stream/`,
        the raw `query`, and the player's `Range`, `If-Range` and `Accept`."""
        raise NotFound(f"{source.id} relays no streams")
