"""News: headlines from groups of RSS and Atom feeds, a `news.feed` entity per group."""

import asyncio
import time
from collections.abc import Sequence
from urllib.parse import urlsplit

from pydantic import ValidationError
from shelter_core import Connection, OperationFailed, Page, Plugin, Scope, ShelterError, action

from shelter_news.cache import Cache, FeedCache, refreshed
from shelter_news.fetch import NotModified, RetryLater, fetch, waiting
from shelter_news.merge import Source, merge
from shelter_news.parse import PARSER_VERSION, parse
from shelter_news.settings import FeedSource, Group, NewsSettings
from shelter_news.types import Article, Feed

__all__ = ["PLUGIN", "Article", "Feed", "FeedSource", "Group", "NewsSettings"]

CACHE = "feeds"  # store key


class News(Connection[NewsSettings]):
    def __init__(self, scope: Scope, settings: NewsSettings) -> None:
        super().__init__(scope, settings)
        # A feed in two groups is fetched once.
        self._urls = list(dict.fromkeys(str(f.url) for g in settings.groups for f in g.feeds))
        self._cache = Cache()
        self._failures: dict[str, str] = {}  # by URL
        # `refresh` and the timer may poll at once; each reads and writes `_cache`.
        self._lock = asyncio.Lock()

    async def start(self) -> None:
        for group in self.settings.groups:
            self.entities.add(group.slug, Feed, group.name, guests=True)
        await self._load()
        await self.poll()
        # A feed that asked to wait answered; its stored entries still show.
        asked_to_wait = {u for u, f in self._cache.feeds.items() if f.retry_until is not None}
        if len(self._failures.keys() - asked_to_wait) == len(self._urls):
            raise OperationFailed(f"every feed fails: {self._failing()}")
        self.every(self.settings.poll_seconds, self.poll, now=False)

    async def _load(self) -> None:
        stored = await self.store.get(CACHE)
        if stored is None:
            return
        try:
            cache = Cache.model_validate(stored)
        except ValidationError as err:
            self.log.warning("ignoring the stored feeds: %s", err)
            return
        feeds = {u: f for u, f in cache.feeds.items() if u in self._urls}
        if cache.parser != PARSER_VERSION:
            # Entries an older parser read: fetch every feed in full, and keep their times.
            stale = {"etag": None, "last_modified": None}
            feeds = {u: f.model_copy(update=stale) for u, f in feeds.items()}
        self._cache = Cache(parser=PARSER_VERSION, feeds=feeds)

    async def poll(self) -> None:
        async with self._lock:
            now = time.time()
            async with asyncio.TaskGroup() as tasks:
                polls = {url: tasks.create_task(self._poll(url, now)) for url in self._urls}
            results = {url: task.result() for url, task in polls.items()}
            self._failures = {url: err for url, (_, err) in results.items() if err is not None}
            feeds = {url: feed for url, (feed, _) in results.items()}
            cache = Cache(parser=PARSER_VERSION, feeds=feeds)
            if cache != self._cache:
                await self.store.set(CACHE, cache.model_dump(mode="json"))
                self._cache = cache
            for group in self.settings.groups:
                items = merge([self._source(f) for f in group.feeds], self.settings.max_items)
                self.entities[group.slug].set(Feed(items=items))

    async def _poll(self, url: str, now: float) -> tuple[FeedCache, str | None]:
        """The feed after one fetch, and why it failed, if it did."""
        cached = self._cache.feeds.get(url, FeedCache())
        if cached.retry_until is not None:
            if now < cached.retry_until:
                return cached, waiting(cached.retry_until)
            cached = cached.model_copy(update={"retry_until": None})
        try:
            answer = await fetch(self.http, url, cached.validators)
            if isinstance(answer, NotModified):
                v = answer.validators
                changes = {"etag": v.etag, "last_modified": v.last_modified, "retry_until": None}
                return cached.model_copy(update=changes), None
            parsed = await asyncio.to_thread(
                parse, answer.body, url=answer.url, content_type=answer.content_type
            )
            feed = refreshed(
                cached, parsed, answer.validators, now=now, keep=self.settings.max_items
            )
            return feed, None
        except RetryLater as err:
            return cached.model_copy(update={"retry_until": err.until}), str(err)
        except ShelterError as err:
            return cached, str(err)

    def _source(self, feed: FeedSource) -> Source:
        url = str(feed.url)
        cached = self._cache.feeds.get(url, FeedCache())
        return Source(feed.name or cached.title or _host(url), cached.entries)

    def _failing(self) -> str:
        return "; ".join(f"{self._name(url)}: {err}" for url, err in self._failures.items())

    def _name(self, url: str) -> str:
        named = (f.name for g in self.settings.groups for f in g.feeds if str(f.url) == url)
        cached = self._cache.feeds.get(url)
        return next((n for n in named if n), None) or (cached and cached.title) or _host(url)

    async def health(self) -> str | None:
        if not self._failures:
            return None
        return f"{len(self._failures)} of {len(self._urls)} feeds fail: {self._failing()}"

    @action("Fetch every feed now.", agent=False, timeout=60)
    async def refresh(self) -> None:
        await self.poll()

    def pages(self) -> Sequence[Page]:
        return [
            Page(
                "news",
                {"en": "News", "el": "Ειδήσεις"},
                icon="newspaper",
                guests=True,
                entities=[g.slug for g in self.settings.groups],
            )
        ]


def _host(url: str) -> str:
    return urlsplit(url).hostname or url


PLUGIN = Plugin(
    "news",
    "News (RSS and Atom)",
    News,
    types=[Feed],
    start_timeout=60,  # every feed at once, each up to fetch.TIMEOUT, then parsing
    guidance=(
        "A news.feed entity is one group of news feeds; its snapshot shows count, "
        "latest_title and latest_at. For a group's headlines, call state on its entity: "
        "`items` lists each article's title, source, published, link and summary, newest "
        "first."
    ),
)
