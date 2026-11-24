"""A group's items from its feeds' entries."""

from collections.abc import Sequence
from dataclasses import dataclass

from shelter_core import Timestamp, Value

from shelter_news.cache import Kept
from shelter_news.links import normalise

QUIET = 3  # each feed's newest entries that a busy feed cannot push out


class Article(Value):
    """One headline."""

    id: str  # the entry's guid, else its link
    title: str
    link: str
    source: str  # the feed's name in the settings, else its own title
    published: Timestamp | None = None
    summary: str = ""  # plain text, a paragraph a line
    image: str | None = None
    first_seen: Timestamp | None = None  # when the hub first saw it


@dataclass(frozen=True, slots=True)
class Source:
    name: str
    entries: Sequence[Kept]  # newest first


def merge(sources: Sequence[Source], max_items: int) -> list[Article]:
    """One article per link: first each feed's newest three, then the rest newest first,
    cut to `max_items` and sorted newest first."""
    first = [(s.name, e) for s in sources for e in s.entries[:QUIET]]
    rest = [(s.name, e) for s in sources for e in s.entries[QUIET:]]
    chosen: dict[str, Article] = {}
    for name, entry in [*_newest(first), *_newest(rest)]:
        if len(chosen) == max_items:
            break
        chosen.setdefault(normalise(entry.link), _article(name, entry))
    return sorted(chosen.values(), key=lambda a: a.published or 0.0, reverse=True)


def _newest(entries: list[tuple[str, Kept]]) -> list[tuple[str, Kept]]:
    return sorted(entries, key=lambda pair: pair[1].date, reverse=True)


def _article(source: str, entry: Kept) -> Article:
    return Article(
        id=entry.id,
        title=entry.title,
        link=entry.link,
        source=source,
        published=entry.date,
        summary=entry.summary,
        image=entry.image,
        first_seen=entry.first_seen,
    )
