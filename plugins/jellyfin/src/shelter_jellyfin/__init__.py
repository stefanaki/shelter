"""Jellyfin: a media server's library as a `media_source` entity and a page. Browse and search
it, show its home and an item's detail, stream its films to screen players, serve its artwork,
and report and set what was watched."""

import asyncio
import secrets
from collections.abc import Sequence
from typing import cast

from pydantic import Field, model_validator
from shelter_core import (
    Connection,
    InvalidArguments,
    NotFound,
    Page,
    Plugin,
    Ref,
    Scope,
    Secret,
    Settings,
    action,
    describe_error,
    media,
)
from shelter_core.media import (
    Cursor,
    Image,
    ItemId,
    MediaDetail,
    MediaItem,
    MediaKind,
    MediaPage,
    MediaSection,
    MediaSort,
    MediaSource,
    PlayState,
    Relayed,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    offset_cursor,
    split_item_id,
)

from shelter_jellyfin import items, streams
from shelter_jellyfin.detail import detail as item_detail
from shelter_jellyfin.dto import Item
from shelter_jellyfin.home import SHELF
from shelter_jellyfin.home import home as shelves
from shelter_jellyfin.items import SHELVES, jellyfin_id, media_item
from shelter_jellyfin.progress import Progress
from shelter_jellyfin.relay import relay as relay_stream
from shelter_jellyfin.server import CHILD_ORDER, Params, Server, order

VERSION = "0.1.0"
LOCAL_ID = "library"
STORE_DEVICE = "device_id"
PAGE = 60
SEARCH_PAGE = 30
PING_SECONDS = 60.0
WARM_TIMEOUT = 60.0
# What browsing a library lists, by Jellyfin collection type: flat, not the folder tree.
LIBRARY_LISTS: dict[str, str] = {"movies": "Movie", "tvshows": "Series", "boxsets": "BoxSet"}
# What a search finds, by kind, as Jellyfin's item types.
SEARCH_TYPES: dict[MediaKind, str] = {
    "movie": "Movie",
    "series": "Series",
    "episode": "Episode",
    "collection": "BoxSet",
}
URL = r"^https?://\S+$"


class JellyfinSettings(Settings):
    url: str = Field(
        pattern=URL,
        title="Server URL",
        description="Where the hub reaches the server",
        examples=["http://10.0.0.5:8096"],
    )
    username: str = Field(default="shelter", description="A Jellyfin user without admin rights")
    password: Secret[str] = Field(description="That user's password")
    name: str = Field(default="Jellyfin", description="Shown in the UI")

    @model_validator(mode="before")
    @classmethod
    def _drop_stream_url(cls, data: object) -> object:
        # Older settings carry `stream_url`; the hub relays every stream, so it is ignored.
        if isinstance(data, dict):
            return {k: v for k, v in cast(dict[str, object], data).items() if k != "stream_url"}
        return data


class Jellyfin(Connection[JellyfinSettings], media.Source):
    def __init__(self, scope: Scope, settings: JellyfinSettings) -> None:
        super().__init__(scope, settings)
        self.server = Server(
            self.http,
            settings.url,
            settings.username,
            settings.password.get_secret_value(),
            version=VERSION,
        )
        self._progress = Progress(self.server, self.log)
        self._source = f"{self.id}.{LOCAL_ID}"

    async def start(self) -> None:
        # A wrong password or no server fails the start.
        await self.server.login(await self._device_id())
        info = await self.server.info()
        # Everyone at home may browse the films and play them on the TV.
        library = self.entities.add(
            LOCAL_ID,
            MediaSource,
            self.settings.name,
            capabilities=("browse", "search", "stream"),
            guests=True,
        )
        library.set(
            MediaSource(server=f"{info.server_name or 'Jellyfin'} (Jellyfin {info.version or '?'})")
        )
        self.every(PING_SECONDS, self._ping, now=False)

    def pages(self) -> Sequence[Page]:
        return [
            Page(LOCAL_ID, self.settings.name, icon="film-strip", guests=True, entities=[LOCAL_ID])
        ]

    async def _device_id(self) -> str:
        """Jellyfin lists a session per device: keep one id across restarts."""
        stored = await self.store.get(STORE_DEVICE)
        if isinstance(stored, str) and stored:
            return stored
        device_id = f"shelter-hub-{secrets.token_hex(6)}"
        await self.store.set(STORE_DEVICE, device_id)
        return device_id

    async def _ping(self) -> None:
        await self.server.info()

    def _native(self, source: Ref[MediaSource], item: str) -> str:
        source_id, native = split_item_id(item)
        if source_id != source.id:
            raise InvalidArguments(f"{item} is not from {source.id}")
        return native

    def _item(self, source: Ref[MediaSource], item: str) -> str:
        """The Jellyfin id of an `item:` id."""
        return jellyfin_id(self._native(source, item), "item:")

    def _page(
        self,
        found: list[Item],
        node: str | None,
        title: str | None,
        nxt: str | None = None,
        total: int | None = None,
    ) -> MediaPage:
        shown = tuple(media_item(self._source, dto) for dto in found)
        return MediaPage(
            source=self._source, node=node, title=title, items=shown, next=nxt, total=total
        )

    # -- browse and search --

    async def browse(
        self,
        source: Ref[MediaSource],
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        ordered = sort is not None or reverse or unwatched
        if node is None:
            _unordered(ordered, "The top level of the library")
            return await self._root()
        native = self._native(source, node)
        start = offset_cursor(cursor)
        if native in SHELVES:
            _unordered(ordered, SHELVES[native])
            shelf = {
                "resume": self.server.resume,
                "latest": self.server.latest,
                "nextup": self.server.next_up,
            }[native]
            return self._page(items.unique(await shelf(SHELF)), node, SHELVES[native])
        params: dict[str, str | int]
        if native.startswith("view:"):
            view_id = jellyfin_id(native, "view:")
            view = next((v for v in await self.server.views() if v.id == view_id), None)
            if view is None:
                raise NotFound(f"no Jellyfin library {view_id}")
            params = {"ParentId": view_id, "SortBy": "SortName"}
            params |= order(sort, reverse, unwatched, "SortName")
            if listed := LIBRARY_LISTS.get(view.collection_type or ""):
                params |= {"Recursive": "true", "IncludeItemTypes": listed}
            title = view.name
            page = await self.server.items(_paged(params, start, PAGE))
        else:
            parent = jellyfin_id(native, "item:")
            params = {"ParentId": parent, "SortBy": CHILD_ORDER}
            params |= order(sort, reverse, unwatched, CHILD_ORDER)
            dto, page = await asyncio.gather(
                self.server.item(parent), self.server.items(_paged(params, start, PAGE))
            )
            title = dto.name
        nxt = str(start + PAGE) if start + PAGE < page.total else None
        return self._page(page.items, node, title, nxt, page.total_record_count)

    async def _root(self) -> MediaPage:
        resume, views = await asyncio.gather(self.server.resume(1), self.server.views())
        shown: list[MediaItem] = []
        if resume:
            shown.append(items.folder(self._source, "resume", SHELVES["resume"]))
        shown.append(items.folder(self._source, "latest", SHELVES["latest"]))
        if any(v.collection_type == "tvshows" for v in views):
            shown.append(items.folder(self._source, "nextup", SHELVES["nextup"]))
        shown += [items.view_item(self._source, v) for v in views]
        return MediaPage(source=self._source, title=self.settings.name, items=tuple(shown))

    async def search(
        self,
        source: Ref[MediaSource],
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage:
        start = offset_cursor(cursor)
        types = [t for kind, t in SEARCH_TYPES.items() if kinds is None or kind in kinds]
        if not types:
            return self._page([], None, query, total=0)
        params: Params = {
            "searchTerm": query,
            "Recursive": "true",
            "IncludeItemTypes": ",".join(types),
        }
        page = await self.server.items(_paged(params, start, SEARCH_PAGE))
        nxt = str(start + SEARCH_PAGE) if start + SEARCH_PAGE < page.total else None
        return self._page(page.items, None, query, nxt, page.total_record_count)

    async def detail(self, source: Ref[MediaSource], item: ItemId) -> MediaDetail:
        return await item_detail(self.server, self._source, self._item(source, item))

    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]:
        return await shelves(self.server, self._source)

    @action(
        "Mark a film, an episode, or a whole season or series watched in Jellyfin, or not "
        "watched. Not watched also forgets where it was left.",
        guests=True,
    )
    async def set_played(self, source: Ref[MediaSource], item: ItemId, played: bool) -> None:
        await self.server.set_played(self._item(source, item), played)

    # -- hub-only --

    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream:
        jf = self._item(source, request.item)
        picked = await streams.pick(self.server, self._source, jf, request)
        if picked.warm is not None:
            self.spawn(self._warm(picked.warm))
        return picked.stream

    async def _warm(self, path: str) -> None:
        """An extraction can take longer than a player waits. A failed warm-up does not matter."""
        try:
            await self.server.fetch(path, WARM_TIMEOUT)
        except Exception as err:
            self.log.debug("warming a subtitle up: %s", describe_error(err))

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        found = items.parse_image_ref(ref)
        if found is None:
            raise NotFound(f"no image {ref!r}")
        data, content_type = await self.server.image(found.item, found.kind, found.tag, width)
        return Image(data, content_type)

    async def progress(
        self,
        source: Ref[MediaSource],
        item: ItemId,
        position: float,
        state: PlayState,
        session: str | None,
    ) -> None:
        await self._progress.update(self._item(source, item), position, state, session)

    async def relay(
        self, source: Ref[MediaSource], path: str, query: str, headers: dict[str, str]
    ) -> Relayed:
        return await relay_stream(self.server, path, query, headers)


def _unordered(ordered: bool, what: str) -> None:
    if ordered:
        raise InvalidArguments(f"{what} can't be sorted or filtered")


def _paged(params: Params, start: int, limit: int) -> Params:
    return {**params, "StartIndex": start, "Limit": limit}


PLUGIN = Plugin(
    "jellyfin",
    "Jellyfin",
    Jellyfin,
    guidance=(
        "The film and series library. Find a title with media.search; browse only when asked "
        "what there is; to find what is new or not yet watched, browse a library with `sort` "
        "or `unwatched`. media.detail tells what a title is about and lists a series' episodes. "
        "Films resume where they were left unless resume is false. Its items "
        "play on screen players (the Shelter app on a TV), not on Spotify devices."
    ),
)
