"""The news plugin's settings: groups of feeds."""

import re
import unicodedata

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator
from shelter_core import Settings


def slug(name: str) -> str:
    """A group's entity local id: "World news" -> world_news, "Ελλάδα" -> ελλάδα."""
    return re.sub(r"\W+", "_", unicodedata.normalize("NFKC", name).casefold()).strip("_")


class FeedSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: HttpUrl
    name: str | None = Field(
        None, max_length=60, description="Shown as the source; the feed's own title if empty"
    )


class Group(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=60)
    feeds: list[FeedSource] = Field(min_length=1)

    @property
    def slug(self) -> str:
        return slug(self.name)


class NewsSettings(Settings):
    groups: list[Group] = Field(min_length=1, description="A card and a tab per group")
    poll_seconds: int = Field(900, ge=300, le=86400)
    max_items: int = Field(30, ge=5, le=100, description="Headlines per group")

    @field_validator("groups")
    @classmethod
    def _unique(cls, groups: list[Group]) -> list[Group]:
        seen: dict[str, str] = {}
        for group in groups:
            if not group.slug:
                raise ValueError(f"group {group.name!r} needs a letter or a digit in its name")
            if (other := seen.get(group.slug)) is not None:
                raise ValueError(f"groups {other!r} and {group.name!r} have one id: {group.slug}")
            seen[group.slug] = group.name
        return groups
