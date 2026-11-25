"""A stream source's bytes through the media connection's route `stream/<source>/<path>`
(§7.2), so no player holds the source's address or credentials."""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import pytest
from hub_http import bearer, http_client, hub_app, served
from shelter_core import Connection, Entity, NotFound, Plugin, Role, Settings, State
from shelter_media import (
    Cursor,
    ItemId,
    Library,
    LibraryState,
    MediaPage,
    MediaSort,
    Relayed,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
)
from shelter_media_plugin import PLUGIN, connection, relay
from shelter_media_plugin.connection import Media
from supervision import WAIT, SupervisedHub, supervising


@dataclass
class Asked:
    path: str
    query: str
    headers: dict[str, str]


@dataclass
class Upstream:
    """What the films' server was asked, and how often a response was closed."""

    asked: list[Asked] = field(default_factory=list[Asked])
    closed: int = 0
    endless: bool = False
    stall: bool = False
    step: float = 0.0  # each of the three requests that open a stream takes this long
    kind: str = "video/mp4"
    extra: dict[str, str] = field(default_factory=dict[str, str])

    def reset(self) -> None:
        self.asked.clear()
        self.closed = 0
        self.endless = self.stall = False
        self.step = 0.0
        self.kind = "video/mp4"
        self.extra = {}


UPSTREAM = Upstream()


class Films(Library[LibraryState], package="films", type_name="library"):
    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=self.id, items=())

    async def search(
        self, query: SearchText, cursor: Cursor | None = None, kinds: SearchKinds | None = None
    ) -> MediaPage:
        return MediaPage(source=self.id, items=())

    async def stream(self, request: StreamRequest) -> Stream:
        raise NotFound("no streams")

    async def relay(self, path: str, query: str, headers: Mapping[str, str]) -> Relayed:
        UPSTREAM.asked.append(Asked(path, query, dict(headers)))
        if not path.startswith("videos/"):
            raise NotFound(f"no stream {path!r}")
        for _ in range(3):
            await asyncio.sleep(UPSTREAM.step)

        async def body() -> AsyncIterator[bytes]:
            yield b"0123"
            if UPSTREAM.stall:
                await asyncio.sleep(60)
            while UPSTREAM.endless:
                await asyncio.sleep(0.01)
                yield b"x" * 1024
            yield b"4567"

        async def close() -> None:
            UPSTREAM.closed += 1

        answer = {
            "Content-Type": UPSTREAM.kind,
            "content-range": "bytes 2-9/100",
            "accept-ranges": "bytes",
            **UPSTREAM.extra,
        }
        return Relayed(206, answer, body(), close)


class Cinema(Connection[Settings]):
    async def start(self) -> None:
        self.add(Films("shared", name="Shared", guests=True)).state = LibraryState()
        self.add(Films("private", name="Private")).state = LibraryState()


class Note(Entity[State], package="notes"):
    pass


class Notes(Connection[Settings]):
    async def start(self) -> None:
        self.add(Note("shopping", name="Shopping", guests=True)).state = State()


CINEMA = Plugin("films", "Films", Cinema, types=[Films])
NOTES = Plugin("notes", "Notes", Notes, types=[Note])


@dataclass(frozen=True, slots=True)
class Site:
    hub: SupervisedHub
    http: httpx.AsyncClient

    async def get(self, path: str, role: Role = "owner", **headers: str) -> httpx.Response:
        headers |= await bearer(self.hub, role)
        return await self.http.get(f"/c/media/{path}", headers=headers)


@asynccontextmanager
async def running(tmp_path: Path) -> AsyncGenerator[SupervisedHub]:
    UPSTREAM.reset()
    async with supervising(tmp_path, [PLUGIN, CINEMA, NOTES]) as hub:
        await hub.start("media", "media", Media)
        await hub.start("films", "films", Cinema)
        await hub.start("notes", "notes", Notes)
        yield hub


@pytest.fixture
async def site(tmp_path: Path) -> AsyncIterator[Site]:
    async with running(tmp_path) as hub, http_client(hub_app(hub)) as http:
        yield Site(hub, http)


@pytest.fixture
async def socket_hub(tmp_path: Path) -> AsyncIterator[Site]:
    """On a real socket: a player that goes away, or a body cut short."""
    async with (
        running(tmp_path) as hub,
        served(hub_app(hub)) as base,
        httpx.AsyncClient(base_url=base) as http,
    ):
        yield Site(hub, http)


async def eventually_closed() -> None:
    async with asyncio.timeout(WAIT):
        while UPSTREAM.closed == 0:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def test_a_byte_range_is_relayed_with_its_headers(site: Site) -> None:
    response = await site.get(
        "stream/films.shared/videos/f1/stream?static=true&MediaSourceId=m1",
        Range="bytes=2-9",
        Cookie="other=1",
    )

    assert response.status_code == 206
    assert response.content == b"01234567"
    assert response.headers["content-range"] == "bytes 2-9/100"
    assert response.headers["accept-ranges"] == "bytes"
    assert response.headers["content-type"] == "video/mp4"
    assert response.headers["x-content-type-options"] == "nosniff"
    [asked] = UPSTREAM.asked
    assert (asked.path, asked.query) == ("videos/f1/stream", "static=true&MediaSourceId=m1")
    # Only what says which bytes: never the client's token or cookies.
    assert asked.headers == {"range": "bytes=2-9", "accept": "*/*"}
    assert UPSTREAM.closed == 1


async def test_a_guest_gets_only_the_streams_of_sources_it_may_see(site: Site) -> None:
    shared = await site.get("stream/films.shared/videos/f1/stream", "guest")
    hidden = await site.get("stream/films.private/videos/f1/stream", "guest")
    shown = await site.get("stream/films.private/videos/f1/stream")
    await site.hub.supervisor.set_enabled("films", False)
    stopped = await site.get("stream/films.shared/videos/f1/stream", "guest")
    down = await site.get("stream/films.shared/videos/f1/stream")

    assert (shared.status_code, hidden.status_code, shown.status_code) == (206, 404, 206)
    assert (stopped.status_code, down.status_code) == (404, 503)
    assert len(UPSTREAM.asked) == 2


async def test_the_source_refuses_what_is_not_a_stream(site: Site) -> None:
    response = await site.get("stream/films.shared/Users/me")

    assert response.status_code == 404


@pytest.mark.parametrize("path", ["stream/notes.shopping/videos/f1", "stream/nowhere.x/videos/f1"])
async def test_only_a_stream_source_has_streams(site: Site, path: str) -> None:
    assert (await site.get(path)).status_code == 404
    assert (await site.get(path, "guest")).status_code == 404


async def test_a_stream_needs_a_paired_client(site: Site) -> None:
    response = await site.http.get("/c/media/stream/films.shared/videos/f1/stream")

    assert response.status_code == 401
    assert UPSTREAM.asked == []


async def test_the_upstream_response_closes_when_the_player_goes(socket_hub: Site) -> None:
    UPSTREAM.endless = True
    owner = await bearer(socket_hub.hub)
    async with socket_hub.http.stream(
        "GET", "/c/media/stream/films.shared/videos/f1/stream", headers=owner
    ) as response:
        async for _ in response.aiter_raw():
            break

    await eventually_closed()
    assert UPSTREAM.closed == 1


async def test_a_stalled_upstream_ends_the_response(
    socket_hub: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(relay, "CHUNK_TIMEOUT", 0.2)
    UPSTREAM.stall = True

    with pytest.raises(httpx.RemoteProtocolError):
        await socket_hub.get("stream/films.shared/videos/f1/stream")

    await eventually_closed()


async def test_the_whole_relay_call_is_bounded_not_each_request(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(connection, "STREAM_TIMEOUT", 0.3)
    UPSTREAM.step = 0.2

    response = await site.get("stream/films.shared/videos/f1/stream")

    assert response.status_code == 504
    assert "relay on films.shared" in response.json()["detail"]


async def test_only_the_headers_that_say_which_bytes_come_back(site: Site) -> None:
    UPSTREAM.extra = {"Set-Cookie": "jellyfin=1", "X-Powered-By": "Kestrel"}

    response = await site.get("stream/films.shared/videos/f1/stream")

    assert response.status_code == 206
    assert "set-cookie" not in response.headers
    assert "x-powered-by" not in response.headers


@pytest.mark.parametrize("kind", ["text/html; charset=utf-8", "image/svg+xml", "text/javascript"])
async def test_a_stream_that_is_a_page_or_a_script_is_refused(site: Site, kind: str) -> None:
    UPSTREAM.kind = kind

    response = await site.get("stream/films.shared/videos/f1/attachment")

    assert response.status_code == 502
    assert kind.split(";")[0] in response.json()["detail"]
    assert UPSTREAM.closed == 1
