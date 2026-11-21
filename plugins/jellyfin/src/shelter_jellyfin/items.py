"""Jellyfin items as media items, and the native ids and image refs the plugin hands out.

Native ids (after `<source entity id>:`):

    view:<id>    a library (Movies, Collections, …)
    item:<id>    any item: a movie or episode to play, a series, season or collection to browse
    resume       Continue watching
    latest       Recently added
    nextup       Next up (series only)

An image ref is `<item id>/<kind>/<tag>`: the tag changes with the picture, so a ref names one
version of it and the hub's image cache never serves an old one.
"""

import re
from dataclasses import dataclass
from typing import Literal

from shelter_core import InvalidArguments
from shelter_core.media import MediaItem, MediaKind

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


def media_item(source: str, dto: Item) -> MediaItem:
    playable = dto.type in PLAYABLE
    return MediaItem(
        id=f"{source}:item:{dto.id}",
        source=source,
        kind=KINDS.get(dto.type, "folder"),
        title=dto.name or "?",
        subtitle=_subtitle(dto),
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


def _subtitle(dto: Item) -> str | None:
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
            return str(dto.production_year) if dto.production_year else None


def unique(dtos: list[Item]) -> list[Item]:
    seen: set[str] = set()
    out: list[Item] = []
    for dto in dtos:
        if dto.id not in seen:
            seen.add(dto.id)
            out.append(dto)
    return out
