"""The media contracts: `Player` plays items, `Source` lists and streams them.

    media_source ──media.play(player, item)──► media_player
    (Jellyfin, Spotify)                        (the Shelter app on a TV, a Spotify device)

A player that plays its own catalog (Spotify) handles the item itself; a player that plays
streams (the screen) asks the item's source for a `Stream`.
"""

from typing import Annotated, Literal

from pydantic import Field

from shelter_core.contract import Contract
from shelter_core.entities import Ref
from shelter_core.errors import InvalidArguments, NotFound
from shelter_core.media.values import (
    Cursor,
    Image,
    ItemId,
    MediaPage,
    MediaPlayer,
    MediaSource,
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


class Source(Contract, namespace="media", entity_type=MediaSource):
    @query(
        "List what's in a media library. Without a node: the top level (e.g. 'Continue "
        "watching', 'Movies', 'Your playlists'). With a node (the id of a browsable item from "
        "an earlier result): its contents. Pass `cursor` from a result's `next` to get more.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def browse(
        self, source: Ref[MediaSource], node: ItemId | None = None, cursor: Cursor | None = None
    ) -> MediaPage: ...

    @query(
        "Search a media library by title, artist or name. Returns items to play or browse.",
        guests=True,
        agent=True,
        timeout=20,
    )
    async def search(
        self, source: Ref[MediaSource], query: SearchText, cursor: Cursor | None = None
    ) -> MediaPage: ...

    # Hub-only: the screen and the image route call these in-process.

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
