"""The news plugin in a real hub, against a double of the web's feeds."""

import asyncio
import time
from collections.abc import AsyncIterator, Callable
from email.utils import formatdate
from pathlib import Path

import httpx
import pytest
import shelter_news
from live import NOTES, serve, synced
from pydantic import JsonValue, ValidationError
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.hub import Hub
from shelter.wire import ConnectionAdminOut
from shelter_core import PermissionDenied
from shelter_news import PLUGIN, Feed, NewsSettings
from shelter_news.fetch import USER_AGENT
from shelter_news.parse import PARSER_VERSION

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "tv")
NOW = time.time()
HOUR = 3600.0

BBC = "https://bbc.test/rss"
ERT = "https://ert.test/feed"
QUIET = "https://quiet.test/feed"

type Item = tuple[str, str, float | None]  # title, link, published


def item(n: int, host: str, hours_ago: float | None) -> Item:
    return (
        f"{host} {n}",
        f"https://{host}/{n}",
        None if hours_ago is None else NOW - hours_ago * HOUR,
    )


def rss(title: str, items: list[Item]) -> bytes:
    entries = "".join(
        f"<item><title>{t}</title><link>{link}</link>"
        + (f"<pubDate>{formatdate(at, usegmt=True)}</pubDate>" if at is not None else "")
        + "</item>"
        for t, link, at in items
    )
    channel = f"<title>{title}</title><link>https://example.test/</link>{entries}"
    return f'<?xml version="1.0"?><rss version="2.0"><channel>{channel}</channel></rss>'.encode()


type Answer = Callable[[httpx.Request], httpx.Response]


class Web:
    """The feeds double: answers each URL from `answers` and keeps every request."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.answers: dict[str, Answer] = {}

    def serve(self, url: str, body: bytes, **headers: str) -> None:
        self.answers[url] = lambda _: httpx.Response(200, content=body, headers=headers)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        answer = self.answers.get(str(request.url))
        return answer(request) if answer else httpx.Response(404)

    def fetched(self, url: str) -> list[httpx.Request]:
        return [r for r in self.requests if str(r.url) == url]


@pytest.fixture
def web() -> Web:
    web = Web()
    web.serve(BBC, rss("BBC News", [item(n, "bbc.test", n) for n in range(1, 5)]))
    web.serve(ERT, rss("ERT", [item(n, "ert.test", n + 0.5) for n in range(1, 3)]))
    return web


@pytest.fixture
async def hub(tmp_path: Path, web: Web) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(web))
    async with hub.running():
        yield hub


def group(name: str, *feeds: str | tuple[str, str]) -> JsonValue:
    return {
        "name": name,
        "feeds": [{"url": f} if isinstance(f, str) else {"url": f[0], "name": f[1]} for f in feeds],
    }


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get("news")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def running(hub: Hub, *groups: JsonValue, max_items: int = 30) -> None:
    await hub.connections.add("news", {"groups": list(groups), "max_items": max_items})
    info = await settled(hub)
    assert info.status == "running", info


async def restart(hub: Hub) -> None:
    await hub.connections.set_enabled("news", False)
    await hub.connections.set_enabled("news", True)
    assert (await settled(hub)).status == "running"


async def refresh(hub: Hub) -> None:
    await hub.operations.run("news.refresh", {}, OWNER)


def feed(hub: Hub, local_id: str) -> Feed:
    state = hub.state.get(f"news.{local_id}")
    assert state is not None
    assert isinstance(state.value, Feed)
    return state.value


async def health(hub: Hub) -> str | None:
    found = await hub.operations.run("connections.get", {"id": "news"}, OWNER)
    assert isinstance(found, ConnectionAdminOut)
    return found.health.problem


async def test_each_group_gets_an_entity_of_its_feeds_merged_newest_first(
    hub: Hub, web: Web
) -> None:
    await running(
        hub, group("World news", BBC, ERT), group("Ελλάδα", (ERT, "Δημόσια")), max_items=5
    )

    world = feed(hub, "world_news")
    assert [a.title for a in world.items] == [
        "bbc.test 1",
        "ert.test 1",
        "bbc.test 2",
        "ert.test 2",
        "bbc.test 3",
    ]
    assert world.count == 5
    assert (world.latest_title, world.latest_at) == ("bbc.test 1", world.items[0].published)
    # a source is the feed's name, else its own title
    assert {a.source for a in world.items} == {"BBC News", "ERT"}
    assert {a.source for a in feed(hub, "ελλάδα").items} == {"Δημόσια"}
    # a feed in two groups is fetched once
    assert len(web.fetched(ERT)) == 1
    entity, _ = hub.operations.target("news.world_news")
    assert (entity.name, entity.guests) == ("World news", True)


async def test_a_quiet_feed_keeps_its_newest_three_beside_a_busy_one(hub: Hub, web: Web) -> None:
    web.serve(BBC, rss("BBC", [item(n, "bbc.test", n / 10) for n in range(1, 20)]))
    web.serve(QUIET, rss("Quiet", [item(n, "quiet.test", 24 * n) for n in range(1, 6)]))
    await running(hub, group("All", BBC, QUIET), max_items=8)

    assert [a.title for a in feed(hub, "all").items] == [
        *(f"bbc.test {n}" for n in range(1, 6)),
        *(f"quiet.test {n}" for n in range(1, 4)),
    ]


async def test_a_link_with_tracking_parameters_counts_once(hub: Hub, web: Web) -> None:
    web.serve(BBC, rss("BBC", [("Same story", "https://Story.test/a?utm_source=bbc#top", NOW)]))
    web.serve(ERT, rss("ERT", [("Same story", "https://story.test/a?fbclid=1", NOW - 60)]))
    await running(hub, group("All", BBC, ERT))

    assert [(a.title, a.source) for a in feed(hub, "all").items] == [("Same story", "BBC")]


async def test_a_future_date_is_clamped_to_the_fetch(hub: Hub, web: Web) -> None:
    web.serve(BBC, rss("BBC", [("From the future", "https://bbc.test/f", NOW + 30 * 86400)]))
    before = time.time()
    await running(hub, group("All", BBC))

    published = feed(hub, "all").items[0].published
    assert published is not None
    assert before <= published <= time.time()

    await refresh(hub)

    assert feed(hub, "all").items[0].published == published


async def test_an_undated_entry_is_dated_by_when_it_was_first_seen(hub: Hub, web: Web) -> None:
    web.serve(BBC, rss("BBC", [("Undated", "https://bbc.test/u", None)]))
    before = time.time()
    await running(hub, group("All", BBC))
    first = feed(hub, "all").items[0].published
    assert first is not None
    assert before <= first <= time.time()

    await refresh(hub)
    await restart(hub)

    assert feed(hub, "all").items[0].published == first


async def test_the_stored_validators_are_sent_and_a_304_keeps_the_entries_across_a_restart(
    hub: Hub, web: Web
) -> None:
    body = rss("BBC", [item(1, "bbc.test", 1)])
    modified = formatdate(NOW - HOUR, usegmt=True)

    def answer(request: httpx.Request) -> httpx.Response:
        if request.headers.get("If-None-Match") == '"v1"':
            return httpx.Response(304)
        return httpx.Response(
            200, content=body, headers={"ETag": '"v1"', "Last-Modified": modified}
        )

    web.answers[BBC] = answer
    await running(hub, group("All", BBC))
    first = web.fetched(BBC)[0]
    assert "If-None-Match" not in first.headers

    await restart(hub)

    again = web.fetched(BBC)[-1]
    assert (again.headers["If-None-Match"], again.headers["If-Modified-Since"]) == (
        '"v1"',
        modified,
    )
    assert [a.title for a in feed(hub, "all").items] == ["bbc.test 1"]
    assert await health(hub) is None


async def test_a_start_after_a_parser_change_parses_every_feed_again(
    hub: Hub, web: Web, monkeypatch: pytest.MonkeyPatch
) -> None:
    body = rss("BBC", [("Undated", "https://bbc.test/u", None)])
    web.answers[BBC] = lambda request: (
        httpx.Response(304)
        if request.headers.get("If-None-Match") == '"v1"'
        else httpx.Response(200, content=body, headers={"ETag": '"v1"'})
    )
    await running(hub, group("All", BBC))
    seen = feed(hub, "all").items[0].first_seen
    assert seen is not None

    monkeypatch.setattr(shelter_news, "PARSER_VERSION", PARSER_VERSION + 1)
    await restart(hub)

    assert "If-None-Match" not in web.fetched(BBC)[-1].headers
    (item,) = feed(hub, "all").items
    assert (item.first_seen, item.published) == (seen, seen)


async def test_a_retry_after_is_waited_out_and_the_entries_kept(hub: Hub, web: Web) -> None:
    await running(hub, group("All", BBC, ERT))
    web.answers[BBC] = lambda _: httpx.Response(429, headers={"Retry-After": "3600"})

    await refresh(hub)
    await refresh(hub)

    assert len(web.fetched(BBC)) == 2  # the start, then the 429; the wait skips the third
    assert len(web.fetched(ERT)) == 3
    assert sum(a.source == "BBC News" for a in feed(hub, "all").items) == 4
    problem = await health(hub)
    assert problem is not None
    assert problem.startswith("1 of 2 feeds fail: BBC News: ")
    assert "waits until" in problem


async def test_fetching_starts_again_when_the_wait_ends(hub: Hub, web: Web) -> None:
    await running(hub, group("All", BBC))
    body = rss("BBC News", [item(1, "bbc.test", 1)])
    answers = iter(
        [httpx.Response(503, headers={"Retry-After": "0"}), httpx.Response(200, content=body)]
    )
    web.answers[BBC] = lambda _: next(answers)

    await refresh(hub)
    await refresh(hub)

    assert len(web.fetched(BBC)) == 3
    assert [a.title for a in feed(hub, "all").items] == ["bbc.test 1"]
    assert await health(hub) is None


async def test_relative_links_resolve_against_the_redirected_url(hub: Hub, web: Web) -> None:
    moved = "https://new.test/feed"
    web.answers[BBC] = lambda _: httpx.Response(301, headers={"Location": moved})
    web.serve(moved, rss("BBC", [("Moved", "/story", NOW)]))
    await running(hub, group("All", BBC))

    assert [a.link for a in feed(hub, "all").items] == ["https://new.test/story"]


async def test_a_feed_that_asks_to_wait_does_not_fail_the_start(hub: Hub, web: Web) -> None:
    web.answers[BBC] = lambda _: httpx.Response(429, headers={"Retry-After": "3600"})

    await running(hub, group("All", BBC))

    assert feed(hub, "all").items == []


async def test_an_ended_wait_does_not_save_a_start_where_every_feed_fails(
    hub: Hub, web: Web
) -> None:
    web.answers[BBC] = lambda _: httpx.Response(429, headers={"Retry-After": "0"})
    await running(hub, group("All", BBC))
    web.answers[BBC] = lambda _: httpx.Response(500)

    await hub.connections.set_enabled("news", False)
    await hub.connections.set_enabled("news", True)

    assert (await settled(hub)).status == "error"


async def test_a_body_past_5_mb_is_refused(hub: Hub, web: Web) -> None:
    async def endless() -> AsyncIterator[bytes]:
        while True:
            yield b" " * 65536

    web.answers[BBC] = lambda _: httpx.Response(200, content=endless())
    await running(hub, group("All", BBC, ERT))

    assert {a.source for a in feed(hub, "all").items} == {"ERT"}
    problem = await health(hub)
    assert problem is not None
    assert "sent more than 5 MB" in problem


async def test_every_request_sends_the_user_agent(hub: Hub, web: Web) -> None:
    await running(hub, group("All", BBC))

    assert USER_AGENT.startswith("Shelter/")
    assert USER_AGENT.endswith(" (feed reader)")
    assert web.fetched(BBC)[0].headers["User-Agent"] == USER_AGENT


async def test_a_failing_feed_keeps_its_entries_and_shows_in_health(hub: Hub, web: Web) -> None:
    await running(hub, group("All", (BBC, "BBC"), ERT))
    web.answers[BBC] = lambda _: httpx.Response(500)

    await refresh(hub)

    assert {a.source for a in feed(hub, "all").items} == {"BBC", "ERT"}
    assert await health(hub) == "1 of 2 feeds fail: BBC: answered 500"


async def test_a_start_where_every_feed_fails_fails(hub: Hub, web: Web) -> None:
    web.answers.clear()
    await hub.connections.add("news", {"groups": [group("All", BBC, ERT)]})

    info = await settled(hub)

    assert info.status == "error"


async def test_only_the_owner_refreshes(hub: Hub, web: Web) -> None:
    await running(hub, group("World", BBC))

    await refresh(hub)
    with pytest.raises(PermissionDenied):
        await hub.operations.run("news.refresh", {}, GUEST)

    assert len(web.fetched(BBC)) == 2


async def test_the_news_page_reaches_a_guest_in_sync(tmp_path: Path, web: Web) -> None:
    async with serve(tmp_path, [NOTES, PLUGIN], transport=httpx.MockTransport(web)) as live:
        await live.hub.connections.add(
            "news", {"groups": [group("World", BBC), group("Local", ERT)]}
        )
        await settled(live.hub)
        ws, sync = await synced(live, "guest")
        async with ws:
            (page,) = [p for p in sync["pages"] if p["connection"] == "news"]
            assert page == {
                "id": "news.news",
                "connection": "news",
                "title": {"en": "News", "el": "Ειδήσεις"},
                "icon": "newspaper",
                "entities": ["news.world", "news.local"],
                "queries": [],
            }


def test_the_settings_refuse_two_groups_with_one_slug() -> None:
    with pytest.raises(ValidationError, match="have one id: world_news"):
        NewsSettings.model_validate(
            {"groups": [group("World news", BBC), group("world-news", ERT)]}
        )
    with pytest.raises(ValidationError):
        NewsSettings.model_validate({"groups": [{"name": "Empty", "feeds": []}]})
