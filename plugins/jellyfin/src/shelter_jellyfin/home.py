"""The library's home: Continue watching, Next up, then what was added last to each library."""

import asyncio

from shelter_core.media import MediaSection

from shelter_jellyfin import items
from shelter_jellyfin.dto import Item
from shelter_jellyfin.items import SHELVES
from shelter_jellyfin.server import Server

SHELF = 30
# The libraries with a Recently added shelf: films and episodes, not collections or music.
LATEST_IN = frozenset({"movies", "tvshows", "homevideos", "musicvideos"})


async def home(server: Server, source: str) -> tuple[MediaSection, ...]:
    """The shelves with something on them. A shelf's node browses for more: a library's
    Recently added shelf browses the whole library."""
    # gather, not a TaskGroup: the first error is raised as it is, for its wire code.
    resume, next_up, views = await asyncio.gather(
        server.resume(SHELF), server.next_up(SHELF), server.views()
    )
    views = [view for view in views if view.collection_type in LATEST_IN]
    latest = await asyncio.gather(*(server.latest(SHELF, view.id) for view in views))
    shelves = [
        _section(source, "resume", SHELVES["resume"], resume, "resume"),
        _section(source, "nextup", SHELVES["nextup"], next_up, "nextup"),
    ]
    shelves += [
        _section(source, f"latest:{v.id}", _latest_in(v), found, f"view:{v.id}")
        for v, found in zip(views, latest, strict=True)
    ]
    return tuple(s for s in shelves if s.items)


def _latest_in(view: Item) -> str:
    return f"{SHELVES['latest']} in {view.name}" if view.name else SHELVES["latest"]


def _section(source: str, key: str, title: str, found: list[Item], node: str) -> MediaSection:
    shown = tuple(items.media_item(source, dto) for dto in items.unique(found))
    return MediaSection(id=key, title=title, items=shown, node=f"{source}:{node}")
