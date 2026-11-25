"""The library entity, `jellyfin.library`: the server's films and series on `Library`."""

from collections.abc import Callable, Mapping

from shelter_core import InvalidArguments, NotFound, action
from shelter_media import (
    Cursor,
    Image,
    ItemId,
    Library,
    LibraryState,
    MediaDetail,
    MediaPage,
    MediaSection,
    MediaSort,
    PlayState,
    Relayed,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    split_item_id,
)

from shelter_jellyfin import browsing, items, streams
from shelter_jellyfin.detail import detail as item_detail
from shelter_jellyfin.home import home as shelves
from shelter_jellyfin.items import jellyfin_id
from shelter_jellyfin.progress import Progress
from shelter_jellyfin.relay import relay as relay_stream
from shelter_jellyfin.server import Server


class JellyfinLibrary(Library[LibraryState], type_name="library"):
    def __init__(
        self,
        local_id: str,
        name: str,
        server: Server,
        progress: Progress,
        warm: Callable[[str], None],
    ) -> None:
        # Everyone at home may browse the films and play them on the TV.
        super().__init__(local_id, name=name, guests=True)
        self._server = server
        self._progress = progress
        self._warm = warm

    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        if node is None:
            return await browsing.top(self._server, self.id, self.name, sort, unwatched, reverse)
        native = self._native(node)
        return await browsing.browse(
            self._server, self.id, native, cursor, sort, unwatched, reverse
        )

    async def search(
        self,
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage:
        return await browsing.search(self._server, self.id, query, cursor, kinds)

    async def detail(self, item: ItemId) -> MediaDetail:
        return await item_detail(self._server, self.id, self._item(item))

    async def home(self) -> tuple[MediaSection, ...]:
        return await shelves(self._server, self.id)

    @action(
        "Mark a film, an episode, or a whole season or series watched in Jellyfin, or not "
        "watched. Not watched also forgets where it was left.",
        guests=True,
    )
    async def set_played(self, item: ItemId, played: bool) -> None:
        await self._server.set_played(self._item(item), played)

    async def stream(self, request: StreamRequest) -> Stream:
        if request.item is None:
            raise InvalidArguments(f"{self.name} has no stream of its own; pick an item")
        picked = await streams.pick(self._server, self.id, self._item(request.item), request)
        if picked.warm is not None:
            self._warm(picked.warm)
        return picked.stream

    async def relay(self, path: str, query: str, headers: Mapping[str, str]) -> Relayed:
        return await relay_stream(self._server, path, query, headers)

    async def image(self, ref: str, width: int | None) -> Image:
        found = items.parse_image_ref(ref)
        if found is None:
            raise NotFound(f"no image {ref!r}")
        data, content_type = await self._server.image(found.item, found.kind, found.tag, width)
        return Image(data, content_type)

    async def progress(
        self, item: ItemId, position: float, state: PlayState, session: str | None
    ) -> None:
        await self._progress.update(self._item(item), position, state, session)

    def _native(self, item: str) -> str:
        library, native = split_item_id(item)
        if library != self.id:
            raise InvalidArguments(f"{item} is not from {self.id}")
        return native

    def _item(self, item: str) -> str:
        """The Jellyfin id of an `item:` id."""
        return jellyfin_id(self._native(item), "item:")
