"""What the media pages show beyond a browse page: one item's detail and a source's home."""

from typing import Annotated

from pydantic import Field

from shelter_core.media.values import MediaItem
from shelter_core.values import Value


class MediaSection(Value):
    """A titled row of items: a home shelf, a detail's seasons, episodes or tracks."""

    id: str = Field(description="Stable within the source, e.g. 'continue', 'season:2'")
    title: str
    items: tuple[MediaItem, ...]
    node: str | None = Field(default=None, description="Item id to media.browse for more")


class MediaPerson(Value):
    name: str
    role: str | None = Field(default=None, description="'Director', a character's name, …")
    image: str | None = Field(default=None, description="Artwork ref for the image proxy")


class MediaDetail(Value):
    """One item as its page shows it. Runtime, artwork and progress are on `item`."""

    item: MediaItem
    overview: str | None = None
    year: int | None = None
    genres: tuple[str, ...] = ()
    rating: Annotated[float, Field(ge=0, le=10)] | None = Field(
        default=None, description="Community rating out of 10"
    )
    age_rating: str | None = Field(default=None, description="e.g. PG-13, 16")
    people: tuple[MediaPerson, ...] = ()
    sections: tuple[MediaSection, ...] = Field(
        default=(), description="Seasons, episodes, tracks, an artist's top tracks and albums"
    )
    parents: tuple[MediaItem, ...] = Field(
        default=(),
        description="The places above the item, outermost first: a film's library; an "
        "episode's library, series and season; an album's artist",
    )
