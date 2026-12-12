import re
from dataclasses import dataclass
from typing import Literal

from shelter_core import InvalidArguments
from shelter_media import MediaItem, MediaKind

from shelter_jellyfin.dto import Item

TICKS = 10_000_000  # Jellyfin ticks per second

KINDS: dict[str, MediaKind] = {
    "Movie": "movie",
    "Series": "series",
    "Season": "season",
    "Episode": "episode",
    "BoxSet": "collection",
    "Folder": "folder",
    "CollectionFolder": "folder",
    "Video": "video",
    "MusicVideo": "video",
    "MusicAlbum": "album",
    "Audio": "track",
    "Playlist": "playlist",
    "MusicArtist": "artist",
}
PLAYABLE = frozenset({"Movie", "Episode", "Video", "MusicVideo"})
SHELVES: dict[str, str] = {
    "resume": "Continue watching",
    "latest": "Recently added",
    "nextup": "Next up",
}
_ID = re.compile(r"^[0-9a-f]{32}$")
_IMAGE_REF = re.compile(
    r"^(?P<id>[0-9a-f]{32})/(?P<kind>Primary|Thumb|Backdrop)/(?P<tag>[0-9a-f]{1,64})$"
)
# A film's folder as a library names it: "Title (Year)", maybe with tags after it.
_TITLED_FOLDER = re.compile(r"^(?P<title>.+?)\s*\((?P<year>\d{4})\)")
# The provider ids that name one film whichever file holds it.
_WORK_IDS = ("Tmdb", "Imdb")


@dataclass(frozen=True, slots=True)
class ImageRef:
    item: str
    kind: str
    tag: str


def ticks(secs: float | None) -> int:
    return int((secs or 0) * TICKS)


def seconds(count: int | None) -> float | None:
    return count / TICKS if count and count > 0 else None


def jellyfin_id(native: str, prefix: Literal["view:", "item:"]) -> str:
    """The Jellyfin id in a native id such as `item:<id>`."""
    jf = native.removeprefix(prefix)
    if not native.startswith(prefix) or not _ID.match(jf):
        raise InvalidArguments(f"{native!r} is not a Jellyfin {prefix.rstrip(':')} id")
    return jf


def image_ref(dto: Item) -> str | None:
    if "Primary" in dto.image_tags:
        return f"{dto.id}/Primary/{dto.image_tags['Primary']}"
    if dto.series_primary_image_tag and dto.series_id:
        return f"{dto.series_id}/Primary/{dto.series_primary_image_tag}"
    return None


def backdrop_ref(dto: Item) -> str | None:
    """The item's own wide artwork, else its series' (an episode, a season)."""
    if dto.backdrop_image_tags:
        return f"{dto.id}/Backdrop/{dto.backdrop_image_tags[0]}"
    if dto.parent_backdrop_item_id and dto.parent_backdrop_image_tags:
        return f"{dto.parent_backdrop_item_id}/Backdrop/{dto.parent_backdrop_image_tags[0]}"
    return None


def parse_image_ref(ref: str) -> ImageRef | None:
    m = _IMAGE_REF.match(ref)
    return ImageRef(m["id"], m["kind"], m["tag"]) if m else None


@dataclass(frozen=True, slots=True)
class _Named:
    title: str
    year: int | None


def _named(dto: Item) -> _Named:
    """The item's title and year. Jellyfin names a film it could not identify after its
    file ("hp7"); the folder that holds it names it as the library does, "Title (Year)"."""
    named = _Named(dto.name or "?", dto.production_year)
    if dto.type != "Movie" or not dto.path or not dto.name:
        return named
    *folders, file = re.split(r"[\\/]", dto.path)
    if not folders or file.rsplit(".", 1)[0].casefold() != dto.name.casefold():
        return named
    found = _TITLED_FOLDER.match(folders[-1])
    if found is None:
        return named
    return _Named(found["title"], dto.production_year or int(found["year"]))


def media_item(source: str, dto: Item) -> MediaItem:
    playable = dto.type in PLAYABLE
    named = _named(dto)
    return MediaItem(
        id=f"{source}:item:{dto.id}",
        source=source,
        kind=KINDS.get(dto.type, "folder"),
        title=named.title,
        subtitle=_subtitle(dto, named.year),
        image=image_ref(dto),
        backdrop=backdrop_ref(dto),
        duration=seconds(dto.run_time_ticks),
        playable=playable,
        browsable=not playable,
        resume=seconds(dto.user_data.playback_position_ticks),
        played=dto.user_data.played,
    )


def folder(source: str, native: str, title: str, kind: MediaKind = "folder") -> MediaItem:
    return MediaItem(
        id=f"{source}:{native}",
        source=source,
        kind=kind,
        title=title,
        playable=False,
        browsable=True,
    )


def view_item(source: str, view: Item) -> MediaItem:
    kind: MediaKind = "collection" if view.collection_type == "boxsets" else "folder"
    shown = folder(source, f"view:{view.id}", view.name or "?", kind)
    return shown.model_copy(update={"image": image_ref(view)})


def _subtitle(dto: Item, year: int | None) -> str | None:
    match dto.type:
        case "Episode":
            season, episode = dto.parent_index_number, dto.index_number
            code = f"S{season} E{episode}" if season is not None and episode is not None else None
            return " · ".join(x for x in (code, dto.series_name) if x) or None
        case "Season":
            return dto.series_name
        case "BoxSet" if dto.child_count:
            return str(dto.child_count)
        case _:
            return str(year) if year else None


def _work(dto: Item) -> str:
    """What makes two items one: two files of a film are two items to Jellyfin, with the same
    provider id or, unidentified, the same title and year. Without a year a title alone is
    too weak to merge two films on."""
    if dto.type != "Movie":
        return dto.id
    for provider in _WORK_IDS:
        if found := dto.provider_ids.get(provider):
            return f"{provider}:{found}"
    named = _named(dto)
    if named.year is None:
        return dto.id
    return f"{named.title.casefold()} ({named.year})"


def unique(dtos: list[Item]) -> list[Item]:
    """Each item once, and a film the library holds twice once."""
    seen: set[str] = set()
    out: list[Item] = []
    for dto in dtos:
        key = _work(dto)
        if key not in seen:
            seen.add(key)
            out.append(dto)
    return out
