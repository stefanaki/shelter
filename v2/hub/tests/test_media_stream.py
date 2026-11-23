"""A media source's stream bytes through the hub: `GET /api/media/<source>/stream/<path>`
(§5.4), so no player holds the source's address or credentials."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import pytest
from live import NOTES, WAIT, Running, serve
from shelter import media as media_module
from shelter_core import Connection, NotFound, Plugin, Ref, Settings, media
from shelter_core.media import MediaPage, MediaSource, Relayed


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
    kind: str = "video/mp4"
    extra: dict[str, str] = field(default_factory=dict[str, str])

    def reset(self) -> None:
        self.asked.clear()
        self.closed = 0
        self.endless = self.stall = False
        self.kind = "video/mp4"
        self.extra = {}


class FilmSettings(Settings):
    pass


UPSTREAM = Upstream()


class Films(Connection[FilmSettings], media.Source):
    async def start(self) -> None:
        self.entities.add("shared", MediaSource, "Shared", guests=True).set(MediaSource())
        self.entities.add("private", MediaSource, "Private").set(MediaSource())

    async def browse(
        self,
        source: Ref[MediaSource],
        node: media.ItemId | None = None,
        cursor: media.Cursor | None = None,
        sort: media.MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self,
        source: Ref[MediaSource],
        query: media.SearchText,
        cursor: media.Cursor | None = None,
        kinds: media.SearchKinds | None = None,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def relay(
        self, source: Ref[MediaSource], path: str, query: str, headers: dict[str, str]
    ) -> Relayed:
        UPSTREAM.asked.append(Asked(path, query, headers))
        if not path.startswith("videos/"):
            raise NotFound(f"no stream {path!r}")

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

        headers = {
            "Content-Type": UPSTREAM.kind,
            "content-range": "bytes 2-9/100",
            "accept-ranges": "bytes",
            **UPSTREAM.extra,
        }
        return Relayed(206, headers, body(), close)


FILMS = Plugin("films", "Films", Films, types=[MediaSource])


@pytest.fixture
async def films(tmp_path: Path) -> AsyncIterator[Running]:
    UPSTREAM.reset()
    async with serve(tmp_path, [NOTES, FILMS]) as running:
        await running.hub.connections.add("films", {})
        async with asyncio.timeout(WAIT):
            while (await running.hub.connections.get("films")).status != "running":  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        yield running


async def get(running: Running, path: str, role: str = "owner", **headers: str) -> httpx.Response:
    headers["Authorization"] = f"Bearer {await running.token(role)}"
    async with httpx.AsyncClient(base_url=running.base, headers=headers) as http:
        return await http.get(path)


async def eventually_closed() -> None:
    async with asyncio.timeout(WAIT):
        while UPSTREAM.closed == 0:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def test_a_byte_range_is_relayed_with_its_headers(films: Running) -> None:
    response = await get(
        films,
        "/api/media/films.shared/stream/videos/f1/stream?static=true&MediaSourceId=m1",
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


async def test_a_guest_gets_only_the_streams_of_sources_it_may_see(films: Running) -> None:
    shared = await get(films, "/api/media/films.shared/stream/videos/f1/stream", "guest")
    hidden = await get(films, "/api/media/films.private/stream/videos/f1/stream", "guest")
    shown = await get(films, "/api/media/films.private/stream/videos/f1/stream")

    assert (shared.status_code, hidden.status_code, shown.status_code) == (206, 404, 206)
    assert len(UPSTREAM.asked) == 2


async def test_the_source_refuses_what_is_not_a_stream(films: Running) -> None:
    response = await get(films, "/api/media/films.shared/stream/Users/me")

    assert response.status_code == 404


@pytest.mark.parametrize(
    "path", ["/api/media/notes.shopping/stream/videos/f1", "/api/media/nowhere.x/stream/videos/f1"]
)
async def test_only_a_media_source_has_streams(films: Running, path: str) -> None:
    assert (await get(films, path)).status_code == 404


async def test_a_stream_needs_a_paired_client(films: Running) -> None:
    async with httpx.AsyncClient(base_url=films.base) as http:
        response = await http.get("/api/media/films.shared/stream/videos/f1/stream")

    assert response.status_code == 401
    assert UPSTREAM.asked == []


async def test_the_upstream_response_closes_when_the_player_goes(films: Running) -> None:
    UPSTREAM.endless = True
    headers = {"Authorization": f"Bearer {await films.token()}"}
    async with (
        httpx.AsyncClient(base_url=films.base, headers=headers) as http,
        http.stream("GET", "/api/media/films.shared/stream/videos/f1/stream") as response,
    ):
        async for _ in response.aiter_raw():
            break

    await eventually_closed()
    assert UPSTREAM.closed == 1


async def test_a_stalled_upstream_ends_the_response(
    films: Running, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(media_module, "CHUNK_TIMEOUT", 0.2)
    UPSTREAM.stall = True

    with pytest.raises(httpx.RemoteProtocolError):
        await get(films, "/api/media/films.shared/stream/videos/f1/stream")

    await eventually_closed()


async def test_only_the_headers_that_say_which_bytes_come_back(films: Running) -> None:
    UPSTREAM.extra = {"Set-Cookie": "jellyfin=1", "X-Powered-By": "Kestrel"}

    response = await get(films, "/api/media/films.shared/stream/videos/f1/stream")

    assert response.status_code == 206
    assert "set-cookie" not in response.headers
    assert "x-powered-by" not in response.headers


@pytest.mark.parametrize("kind", ["text/html; charset=utf-8", "image/svg+xml", "text/javascript"])
async def test_a_stream_that_is_a_page_or_a_script_is_refused(films: Running, kind: str) -> None:
    UPSTREAM.kind = kind

    response = await get(films, "/api/media/films.shared/stream/videos/f1/attachment")

    assert response.status_code == 500
    assert kind.split(";")[0] in response.json()["detail"]
    assert UPSTREAM.closed == 1
