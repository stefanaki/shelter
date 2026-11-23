"""The news plugin's settings: groups of feeds."""

import re
import unicodedata
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator
from shelter_core import Settings
from shelter_core.forms import ADVANCED, Unit


def slug(name: str) -> str:
    """A group's entity local id: "World news" -> world_news, "Ελλάδα" -> ελλάδα."""
    return re.sub(r"\W+", "_", unicodedata.normalize("NFKC", name).casefold()).strip("_")


class FeedSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: HttpUrl = Field(examples=["https://example.org/feed.xml"])
    name: str | None = Field(
        None, max_length=60, description="Shown as the source; the feed's own title if empty"
    )


class Group(BaseModel):
    """A card and a tab of headlines, from its feeds."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=60, examples=["World"])
    feeds: list[FeedSource] = Field(min_length=1)

    @property
    def slug(self) -> str:
        return slug(self.name)


class NewsSettings(Settings):
    groups: list[Group] = Field(min_length=1, description="A card and a tab per group")
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        900, ge=300, le=86400, title="Poll interval"
    )
    max_items: int = Field(30, ge=5, le=100, title="Headlines per group")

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
