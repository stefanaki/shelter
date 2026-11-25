"""Browsing and searching the server: its top level, its shelves, a library and a folder."""

from shelter_core import InvalidArguments, NotFound
from shelter_media import Cursor, MediaItem, MediaKind, MediaPage, MediaSort, offset_cursor

from shelter_jellyfin import items
from shelter_jellyfin.dto import Item
from shelter_jellyfin.home import SHELF
from shelter_jellyfin.items import SHELVES, jellyfin_id, media_item
from shelter_jellyfin.server import CHILD_ORDER, Params, Server, order
from shelter_jellyfin.together import together

PAGE = 60
SEARCH_PAGE = 30
# What browsing a library lists, by Jellyfin collection type: flat, not the folder tree.
LIBRARY_LISTS: dict[str, str] = {"movies": "Movie", "tvshows": "Series", "boxsets": "BoxSet"}
# What a search finds, by kind, as Jellyfin's item types.
SEARCH_TYPES: dict[MediaKind, str] = {
    "movie": "Movie",
    "series": "Series",
    "episode": "Episode",
    "collection": "BoxSet",
}


async def browse(
    server: Server,
    source: str,
    native: str,
    cursor: Cursor | None,
    sort: MediaSort | None,
    unwatched: bool,
    reverse: bool,
) -> MediaPage:
    """A page of the node `<source>:<native>`."""
    node = f"{source}:{native}"
    ordered = sort is not None or reverse or unwatched
    start = offset_cursor(cursor)
    if native in SHELVES:
        _unordered(ordered, SHELVES[native])
        shelf = {"resume": server.resume, "latest": server.latest, "nextup": server.next_up}
        found = items.unique(await shelf[native](SHELF))
        return _page(source, found, node, SHELVES[native])
    if native.startswith("view:"):
        view_id = jellyfin_id(native, "view:")
        view = next((v for v in await server.views() if v.id == view_id), None)
        if view is None:
            raise NotFound(f"no Jellyfin library {view_id}")
        params: dict[str, str | int] = {"ParentId": view_id, "SortBy": "SortName"}
        params |= order(sort, reverse, unwatched, "SortName")
        if listed := LIBRARY_LISTS.get(view.collection_type or ""):
            params |= {"Recursive": "true", "IncludeItemTypes": listed}
        title = view.name
        page = await server.items(_paged(params, start, PAGE))
    else:
        parent = jellyfin_id(native, "item:")
        params = {"ParentId": parent, "SortBy": CHILD_ORDER}
        params |= order(sort, reverse, unwatched, CHILD_ORDER)
        async with together() as group:
            item = group.create_task(server.item(parent))
            children = group.create_task(server.items(_paged(params, start, PAGE)))
        title, page = item.result().name, children.result()
    following = str(start + PAGE) if start + PAGE < page.total else None
    return _page(source, page.items, node, title, following, page.total_record_count)


async def top(
    server: Server, source: str, name: str, sort: MediaSort | None, unwatched: bool, reverse: bool
) -> MediaPage:
    """The shelves that have something on them, then the libraries."""
    _unordered(sort is not None or reverse or unwatched, "The top level of the library")
    async with together() as group:
        resume = group.create_task(server.resume(1))
        views = group.create_task(server.views())
    shown: list[MediaItem] = []
    if resume.result():
        shown.append(items.folder(source, "resume", SHELVES["resume"]))
    shown.append(items.folder(source, "latest", SHELVES["latest"]))
    if any(v.collection_type == "tvshows" for v in views.result()):
        shown.append(items.folder(source, "nextup", SHELVES["nextup"]))
    shown += [items.view_item(source, v) for v in views.result()]
    return MediaPage(source=source, title=name, items=tuple(shown))


async def search(
    server: Server,
    source: str,
    query: str,
    cursor: Cursor | None,
    kinds: tuple[MediaKind, ...] | None,
) -> MediaPage:
    start = offset_cursor(cursor)
    types = [t for kind, t in SEARCH_TYPES.items() if kinds is None or kind in kinds]
    if not types:
        return _page(source, [], None, query, total=0)
    params: Params = {
        "searchTerm": query,
        "Recursive": "true",
        "IncludeItemTypes": ",".join(types),
    }
    page = await server.items(_paged(params, start, SEARCH_PAGE))
    following = str(start + SEARCH_PAGE) if start + SEARCH_PAGE < page.total else None
    return _page(source, page.items, None, query, following, page.total_record_count)


def _page(
    source: str,
    found: list[Item],
    node: str | None,
    title: str | None,
    following: str | None = None,
    total: int | None = None,
) -> MediaPage:
    shown = tuple(media_item(source, dto) for dto in found)
    return MediaPage(
        source=source, node=node, title=title, items=shown, next=following, total=total
    )


def _unordered(ordered: bool, what: str) -> None:
    if ordered:
        raise InvalidArguments(f"{what} can't be sorted or filtered")


def _paged(params: Params, start: int, limit: int) -> Params:
    return {**params, "StartIndex": start, "Limit": limit}
