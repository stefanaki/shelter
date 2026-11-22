"""The news plugin's entity type: `news.feed`, the headlines of one group of feeds."""

from collections.abc import Sequence
from typing import cast

from pydantic import Field, model_validator
from shelter_core import EntityType, Timestamp, Value


class Article(Value):
    """One headline."""

    id: str  # the entry's guid, else its link
    title: str
    link: str
    source: str  # the feed's name in the settings, else its own title
    published: Timestamp | None = None
    summary: str = ""  # plain text, cut to summary.SUMMARY_CHARS
    image: str | None = None
    first_seen: Timestamp | None = None  # when the hub first saw it


class Feed(EntityType):
    # Newest first.
    items: list[Article]
    count: int = Field(default=0, description="How many items; set from `items`")
    latest_title: str | None = Field(default=None, description="The newest item's title")
    latest_at: Timestamp | None = Field(default=None, description="The newest item's date")

    @model_validator(mode="before")
    @classmethod
    def _summary(cls, data: object) -> object:
        # Flat fields, for the agent's snapshot and state triggers.
        if not isinstance(data, dict):
            return data
        fields = cast(dict[str, object], data)
        items = fields.get("items")
        if not isinstance(items, (list, tuple)):
            return fields
        items = cast(Sequence[object], items)
        first = items[0] if items else None
        if isinstance(first, Article):
            title, at = first.title, first.published
        elif isinstance(first, dict):
            head = cast(dict[str, object], first)
            title, at = head.get("title"), head.get("published")
        else:  # no items; anything else is not an article, and field validation refuses it
            title = at = None
        return {**fields, "count": len(items), "latest_title": title, "latest_at": at}
