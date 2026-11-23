"""A media source through the hub: its artwork on `GET /api/media/<source>/image/<ref>`
(§5.4), and its detail and home through the registry (§4.4)."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from live import NOTES, WAIT, Running, call, result, serve, synced
from shelter.media import image_width
from shelter_core import Connection, NotFound, Plugin, Ref, Scope, Settings, media
from shelter_core.media import (
    Image,
    MediaDetail,
    MediaItem,
    MediaPage,
    MediaSection,
    MediaSource,
    split_item_id,
)


class PictureSettings(Settings):
    pass


class Pictures(Connection[PictureSettings], media.Source):
    """Its images say which fetch made them, so a test sees what came from the cache."""

    def __init__(self, scope: Scope, settings: PictureSettings) -> None:
        super().__init__(scope, settings)
        self.fetched = 0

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

    async def detail(self, source: Ref[MediaSource], item: media.ItemId) -> MediaDetail:
        _, native = split_item_id(item)
        return MediaDetail(item=_picture(source, native), overview="A sunset", year=2024)

    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]:
        latest = (_picture(source, "p1"), _picture(source, "p2"))
        return (MediaSection(id="latest", title="Latest", items=latest),)

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        self.fetched += 1
        kind, _, _ = ref.partition("/")
        if kind == "gone":
            raise NotFound(f"no image {ref!r}")
        if kind == "broken":
            raise RuntimeError("the server hung up")
        data = f"{source.local_id}:{ref}@{width}#{self.fetched}".encode()
        return Image(data, "image/svg+xml" if kind == "svg" else "image/jpeg")


def _picture(source: Ref[MediaSource], native: str) -> MediaItem:
    item = media.item_id(source, native)
    return MediaItem(id=item, source=source.id, kind="video", title=native, backdrop=native)


PICTURES = Plugin("pictures", "Pictures", Pictures, types=[MediaSource])


@pytest.fixture
async def pictures(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES, PICTURES]) as running:
        await running.hub.connections.add("pictures", {})
        async with asyncio.timeout(WAIT):
            while (await running.hub.connections.get("pictures")).status != "running":  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        yield running


async def get(running: Running, path: str, role: str = "owner") -> httpx.Response:
    headers = {"Authorization": f"Bearer {await running.token(role)}"}
    async with httpx.AsyncClient(base_url=running.base, headers=headers) as http:
        return await http.get(path)


async def test_a_source_s_artwork_is_served_as_an_image(pictures: Running) -> None:
    response = await get(pictures, "/api/media/pictures.shared/image/a1/Primary/f0?w=300")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "private, max-age=86400"
    # Widths round up to a few sizes, so the cache holds few copies of an image.
    assert response.content == b"shared:a1/Primary/f0@320#1"


async def test_artwork_is_fetched_from_the_source_once(pictures: Running) -> None:
    first = await get(pictures, "/api/media/pictures.shared/image/a1?w=300")
    again = await get(pictures, "/api/media/pictures.shared/image/a1?w=320", "guest")
    other = await get(pictures, "/api/media/pictures.shared/image/a1?w=640")

    assert first.content == again.content == b"shared:a1@320#1"
    assert other.content == b"shared:a1@640#2"


async def test_a_type_that_is_not_an_image_is_refused(pictures: Running) -> None:
    response = await get(pictures, "/api/media/pictures.shared/image/svg/1")

    assert response.status_code == 500
    assert "image/svg+xml" in response.json()["detail"]


async def test_the_source_s_errors_reach_the_client(pictures: Running) -> None:
    gone = await get(pictures, "/api/media/pictures.shared/image/gone/1")
    broken = await get(pictures, "/api/media/pictures.shared/image/broken/1")

    assert gone.status_code == 404
    assert broken.status_code == 500
    assert "the server hung up" in broken.json()["detail"]


async def test_a_guest_gets_only_the_artwork_of_sources_it_may_see(pictures: Running) -> None:
    shown = await get(pictures, "/api/media/pictures.private/image/a1")
    hidden = await get(pictures, "/api/media/pictures.private/image/a1", "guest")
    await pictures.hub.connections.set_enabled("pictures", False)
    stopped = await get(pictures, "/api/media/pictures.private/image/a1", "guest")

    assert shown.status_code == 200
    # Cached by now, and still not for a guest.
    assert hidden.status_code == 404
    # A stopped connection is not told apart from a missing one.
    assert stopped.status_code == 404


@pytest.mark.parametrize(
    "path",
    [
        "/api/media/nowhere.library/image/a1",
        "/api/media/pictures.attic/image/a1",
        "/api/media/notes.shopping/image/a1",
    ],
)
async def test_only_a_media_source_has_artwork(pictures: Running, path: str) -> None:
    assert (await get(pictures, path)).status_code == 404


async def test_a_stopped_source_has_no_artwork(pictures: Running) -> None:
    await pictures.hub.connections.set_enabled("pictures", False)

    response = await get(pictures, "/api/media/pictures.shared/image/a1")

    assert response.status_code == 503


async def test_artwork_needs_a_paired_client(pictures: Running) -> None:
    async with httpx.AsyncClient(base_url=pictures.base) as http:
        response = await http.get("/api/media/pictures.shared/image/a1")

    assert response.status_code == 401


async def test_a_width_out_of_range_is_refused(pictures: Running) -> None:
    for width in ("0", "100000", "wide"):
        response = await get(pictures, f"/api/media/pictures.shared/image/a1?w={width}")
        assert response.status_code == 422


async def test_a_guest_reads_a_source_s_detail_and_home(pictures: Running) -> None:
    ws, _ = await synced(pictures, "guest")
    async with ws:
        detail = await result(
            ws, 1, "media.detail", source="pictures.shared", item="pictures.shared:p1"
        )
        home = await result(ws, 2, "media.home", source="pictures.shared")
        hidden = (await call(ws, 3, "media.home", source="pictures.private"))[-1]

    assert detail["item"]["backdrop"] == "p1"
    assert (detail["overview"], detail["year"], detail["sections"]) == ("A sunset", 2024, [])
    assert [section["id"] for section in home] == ["latest"]
    assert [item["id"] for item in home[0]["items"]] == ["pictures.shared:p1", "pictures.shared:p2"]
    assert hidden["error"]["code"] == "permission_denied"


def test_widths_round_up_to_a_few_sizes() -> None:
    assert [image_width(w) for w in (None, 16, 160, 161, 1280, 4096)] == [
        None,
        160,
        160,
        320,
        1280,
        1280,
    ]
