"""One item as its page shows it: facts, cast and crew, and its seasons, episodes or contents."""

from shelter_media import MediaDetail, MediaItem, MediaPerson, MediaSection

from shelter_jellyfin import items
from shelter_jellyfin.dto import Item, Person
from shelter_jellyfin.items import PLAYABLE, SHELVES
from shelter_jellyfin.server import CHILD_ORDER, Server
from shelter_jellyfin.together import together

PEOPLE = 30
CONTENTS = 60  # a collection's first page; its node browses the rest
# The folders above an item that a page names: its library, series and season.
PARENTS = {"CollectionFolder", "Series", "Season"}


async def detail(server: Server, source: str, jf: str) -> MediaDetail:
    async with together() as group:
        item = group.create_task(server.item(jf))
        ancestors = group.create_task(server.ancestors(jf))
    dto, above = item.result(), ancestors.result()
    rating = dto.community_rating
    return MediaDetail(
        item=items.media_item(source, dto),
        overview=dto.overview or None,
        year=dto.production_year,
        genres=tuple(dto.genres),
        rating=round(rating, 1) if rating is not None and 0 <= rating <= 10 else None,
        age_rating=dto.official_rating or None,
        people=tuple(_person(p) for p in dto.people[:PEOPLE]),
        sections=await _sections(server, source, dto),
        parents=tuple(_parent(source, p) for p in reversed(above) if p.type in PARENTS),
    )


def _parent(source: str, dto: Item) -> MediaItem:
    """A library as the top level lists it, so its id is the one the page knows."""
    return (
        items.view_item(source, dto)
        if dto.type == "CollectionFolder"
        else items.media_item(source, dto)
    )


async def _sections(server: Server, source: str, dto: Item) -> tuple[MediaSection, ...]:
    if dto.type in PLAYABLE:
        return ()
    if dto.type == "Series":
        async with together() as group:
            next_up = group.create_task(server.next_up(1, dto.id))
            episodes = group.create_task(server.episodes(dto.id))
        shown = _items(source, next_up.result())
        first = (MediaSection(id="nextup", title=SHELVES["nextup"], items=shown),) if shown else ()
        return first + _seasons(source, episodes.result())
    params = {"ParentId": dto.id, "SortBy": CHILD_ORDER, "StartIndex": 0, "Limit": CONTENTS}
    page = await server.items(params)
    if dto.type == "Season":
        return _seasons(source, page.items)
    if not page.items:
        return ()
    node = f"{source}:item:{dto.id}"
    title = dto.name or "?"
    return (MediaSection(id="contents", title=title, items=_items(source, page.items), node=node),)


def _seasons(source: str, episodes: list[Item]) -> tuple[MediaSection, ...]:
    """A section per season, in the order the episodes come (specials may come between)."""
    by_season: dict[str, list[Item]] = {}
    for episode in episodes:
        by_season.setdefault(episode.season_id or "", []).append(episode)
    return tuple(
        MediaSection(
            id=f"season:{season}" if season else "episodes",
            title=found[0].season_name or "Episodes",
            items=_items(source, found),
            node=f"{source}:item:{season}" if season else None,
        )
        for season, found in by_season.items()
    )


def _items(source: str, found: list[Item]) -> tuple[MediaItem, ...]:
    return tuple(items.media_item(source, dto) for dto in found)


def _person(person: Person) -> MediaPerson:
    tag = person.primary_image_tag
    return MediaPerson(
        name=person.name or "?",
        role=person.role or person.type,
        image=f"{person.id}/Primary/{tag}" if tag else None,
    )
