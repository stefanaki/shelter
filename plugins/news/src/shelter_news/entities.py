"""The feed entity, `news.feed`: the headlines of one group of feeds."""

from pydantic import Field
from shelter_core import Entity, State, Timestamp

from shelter_news.merge import Article


class FeedState(State):
    items: list[Article]  # newest first
    # Flat fields, for the agent's snapshot and state triggers.
    count: int = Field(description="How many items")
    latest_title: str | None = Field(description="The newest item's title")
    latest_at: Timestamp | None = Field(description="The newest item's date")


class Feed(Entity[FeedState]):
    def __init__(self, local_id: str, name: str) -> None:
        # Everyone at home may read the news, guests and the TV included.
        super().__init__(local_id, name=name, guests=True)
