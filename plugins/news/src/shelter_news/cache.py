"""What the plugin keeps per feed across polls and restarts, in `self.store`."""

from pydantic import BaseModel, Field

from shelter_news.fetch import Validators
from shelter_news.links import normalise
from shelter_news.parse import Parsed


class Kept(BaseModel):
    """An entry, as the last answer had it."""

    id: str
    title: str
    link: str
    published: float | None  # no later than `first_seen`
    summary: str
    image: str | None
    first_seen: float

    @property
    def date(self) -> float:
        return self.published if self.published is not None else self.first_seen


class FeedCache(BaseModel):
    title: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    retry_until: float | None = None
    entries: list[Kept] = Field(default_factory=list[Kept])  # newest first

    @property
    def validators(self) -> Validators:
        return Validators(self.etag, self.last_modified)


class Cache(BaseModel):
    parser: int = 0  # the PARSER_VERSION that read the entries
    feeds: dict[str, FeedCache] = Field(default_factory=dict[str, FeedCache])  # by URL


def refreshed(
    cached: FeedCache, parsed: Parsed, validators: Validators, *, now: float, keep: int
) -> FeedCache:
    """`cached` after a fresh answer: its entries, one per link, newest first and cut to
    `keep`, each with the time it was first seen."""
    seen = {normalise(e.link): e.first_seen for e in cached.entries}
    entries: dict[str, Kept] = {}
    for e in parsed.entries:
        key = normalise(e.link)
        if key in entries:
            continue
        # Clamped to when it was first seen, so a future date does not move on each poll.
        first_seen = seen.get(key, now)
        entries[key] = Kept(
            id=e.id,
            title=e.title,
            link=e.link,
            published=None if e.published is None else min(e.published, first_seen),
            summary=e.summary,
            image=e.image,
            first_seen=first_seen,
        )
    newest = sorted(entries.values(), key=lambda e: e.date, reverse=True)
    return FeedCache(
        title=parsed.title,
        etag=validators.etag,
        last_modified=validators.last_modified,
        entries=newest[:keep],
    )
