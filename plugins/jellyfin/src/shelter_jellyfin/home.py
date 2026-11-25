"""The library's home: Continue watching, Next up, then what was added last to each library."""

from shelter_media import MediaSection

from shelter_jellyfin import items
from shelter_jellyfin.dto import Item
from shelter_jellyfin.items import SHELVES
from shelter_jellyfin.server import Server
from shelter_jellyfin.together import together

SHELF = 30
# The libraries with a Recently added shelf: films and episodes, not collections or music.
LATEST_IN = frozenset({"movies", "tvshows", "homevideos", "musicvideos"})


async def home(server: Server, source: str) -> tuple[MediaSection, ...]:
    """The shelves with something on them. A shelf's node browses for more: a library's
    Recently added shelf browses the whole library."""
    async with together() as group:
        resume = group.create_task(server.resume(SHELF))
        next_up = group.create_task(server.next_up(SHELF))
        views = group.create_task(server.views())
    shown = [view for view in views.result() if view.collection_type in LATEST_IN]
    async with together() as group:
        latest = [group.create_task(server.latest(SHELF, view.id)) for view in shown]
    shelves = [
        _section(source, "resume", SHELVES["resume"], resume.result(), "resume"),
        _section(source, "nextup", SHELVES["nextup"], next_up.result(), "nextup"),
    ]
    shelves += [
        _section(source, f"latest:{v.id}", _latest_in(v), found.result(), f"view:{v.id}")
        for v, found in zip(shown, latest, strict=True)
    ]
    return tuple(s for s in shelves if s.items)


def _latest_in(view: Item) -> str:
    return f"{SHELVES['latest']} in {view.name}" if view.name else SHELVES["latest"]


def _section(source: str, key: str, title: str, found: list[Item], node: str) -> MediaSection:
    shown = tuple(items.media_item(source, dto) for dto in items.unique(found))
    return MediaSection(id=key, title=title, items=shown, node=f"{source}:{node}")
