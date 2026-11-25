"""A library's artwork through the media connection's route `image/<library>/<ref>?w=<width>`
(§7.2), the shape `@shelter/media` builds in `routes.ts`; and its detail and home for a
guest."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path

import httpx
import pytest
from hub_http import bearer, http_client, hub_app
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    NotFound,
    PermissionDenied,
    Plugin,
    Role,
    Settings,
    State,
    action,
)
from shelter_media import (
    Cursor,
    Image,
    ItemId,
    Library,
    LibraryState,
    MediaDetail,
    MediaItem,
    MediaPage,
    MediaSection,
    MediaSort,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    item_id,
    split_item_id,
)
from shelter_media_plugin import PLUGIN
from shelter_media_plugin.connection import Media
from shelter_media_plugin.images import ImageCache, image_width
from supervision import GUEST, SupervisedHub, supervising


class Fetches:
    """How many images the libraries made, so a test sees what came from the cache."""

    count = 0


class Pictures(Library[LibraryState], package="pictures", type_name="library"):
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

    async def detail(self, item: ItemId) -> MediaDetail:
        _, native = split_item_id(item)
        return MediaDetail(item=picture(self.id, native), overview="A sunset", year=2024)

    async def home(self) -> tuple[MediaSection, ...]:
        latest = (picture(self.id, "p1"), picture(self.id, "p2"))
        return (MediaSection(id="latest", title="Latest", items=latest),)

    async def image(self, ref: str, width: int | None) -> Image:
        Fetches.count += 1
        kind, _, _ = ref.partition("/")
        if kind == "gone":
            raise NotFound(f"no image {ref!r}")
        if kind == "busy":
            raise ConnectionUnavailable("the server is starting")
        if kind == "broken":
            raise RuntimeError("the server hung up")
        data = f"{self.local_id}:{ref}@{width}#{Fetches.count}".encode()
        return Image(data, "image/svg+xml" if kind == "svg" else "image/jpeg")


def picture(library: str, native: str) -> MediaItem:
    return MediaItem(
        id=item_id(library, native), source=library, kind="video", title=native, backdrop=native
    )


class Gallery(Connection[Settings]):
    # Set by a test: the next starts fail, so the connection stays down.
    failing = False

    async def start(self) -> None:
        if Gallery.failing:
            raise RuntimeError("the gallery is closed")
        self.add(Pictures("shared", name="Shared", guests=True)).state = LibraryState()
        self.add(Pictures("private", name="Private")).state = LibraryState()

    @action("Fall over")
    async def crash(self) -> None:
        self.spawn(self._fall())

    async def _fall(self) -> None:
        raise RuntimeError("fell over")


class Note(Entity[State], package="notes"):
    pass


class Notes(Connection[Settings]):
    async def start(self) -> None:
        self.add(Note("shopping", name="Shopping", guests=True)).state = State()


GALLERY = Plugin("pictures", "Pictures", Gallery, types=[Pictures])
NOTES = Plugin("notes", "Notes", Notes, types=[Note])


@dataclass(frozen=True, slots=True)
class Site:
    hub: SupervisedHub
    http: httpx.AsyncClient

    async def get(self, path: str, role: Role = "owner") -> httpx.Response:
        return await self.http.get(f"/c/media/{path}", headers=await bearer(self.hub, role))


@pytest.fixture
async def site(tmp_path: Path) -> AsyncIterator[Site]:
    Fetches.count = 0
    Gallery.failing = False
    async with supervising(tmp_path, [PLUGIN, GALLERY, NOTES]) as hub:
        await hub.start("media", "media", Media)
        await hub.start("pictures", "pictures", Gallery)
        await hub.start("notes", "notes", Notes)
        async with http_client(hub_app(hub)) as http:
            yield Site(hub, http)


async def test_a_library_s_artwork_is_served_as_an_image(site: Site) -> None:
    response = await site.get("image/pictures.shared/a1/Primary/f0?w=300")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"] == "private, max-age=86400"
    assert response.headers["x-content-type-options"] == "nosniff"
    # Widths round up to a few sizes, so the cache holds few copies of an image.
    assert response.content == b"shared:a1/Primary/f0@320#1"


async def test_artwork_is_fetched_from_the_library_once(site: Site) -> None:
    first = await site.get("image/pictures.shared/a1?w=300")
    again = await site.get("image/pictures.shared/a1?w=320", "guest")
    other = await site.get("image/pictures.shared/a1?w=640")

    assert first.content == again.content == b"shared:a1@320#1"
    assert other.content == b"shared:a1@640#2"


async def test_a_type_that_is_not_an_image_is_refused(site: Site) -> None:
    response = await site.get("image/pictures.shared/svg/1")

    assert response.status_code == 502
    assert "image/svg+xml" in response.json()["detail"]


async def test_the_library_s_errors_reach_the_client(site: Site) -> None:
    gone = await site.get("image/pictures.shared/gone/1")
    broken = await site.get("image/pictures.shared/broken/1")

    assert gone.status_code == 404
    assert broken.status_code == 502
    assert "the server hung up" in broken.json()["detail"]


async def test_a_visible_library_s_own_unavailability_reaches_a_guest(site: Site) -> None:
    response = await site.get("image/pictures.shared/busy/1", "guest")

    assert response.status_code == 503
    assert "the server is starting" in response.json()["detail"]


async def test_a_guest_gets_only_the_artwork_of_libraries_it_may_see(site: Site) -> None:
    shown = await site.get("image/pictures.private/a1")
    hidden = await site.get("image/pictures.private/a1", "guest")
    await site.hub.supervisor.set_enabled("pictures", False)
    stopped = await site.get("image/pictures.shared/a1", "guest")

    assert shown.status_code == 200
    # Cached by now, and still not for a guest.
    assert hidden.status_code == 404
    # A stopped connection is not told apart from a missing one.
    assert stopped.status_code == 404


async def test_the_owner_s_override_decides_what_a_guest_sees(site: Site) -> None:
    await site.hub.supervisor.set_guests("pictures.private", True)

    response = await site.get("image/pictures.private/a1", "guest")

    assert response.status_code == 200


async def test_a_guest_does_not_get_the_artwork_of_a_crashed_library(site: Site) -> None:
    await site.get("image/pictures.shared/a1")
    Gallery.failing = True
    await site.hub.call("pictures", "pictures.crash")
    await site.hub.until_status("pictures", "error")

    guest = await site.get("image/pictures.shared/a1", "guest")
    owner = await site.get("image/pictures.shared/a1")

    assert guest.status_code == 404
    assert owner.status_code == 503


@pytest.mark.parametrize(
    "path",
    ["image/nowhere.library/a1", "image/pictures.attic/a1", "image/notes.shopping/a1"],
)
async def test_only_a_library_has_artwork(site: Site, path: str) -> None:
    assert (await site.get(path)).status_code == 404
    assert (await site.get(path, "guest")).status_code == 404


async def test_a_stopped_library_has_no_artwork(site: Site) -> None:
    await site.get("image/pictures.shared/a1")
    await site.hub.supervisor.set_enabled("pictures", False)

    response = await site.get("image/pictures.shared/a1")

    assert response.status_code == 503


async def test_artwork_needs_a_paired_client(site: Site) -> None:
    response = await site.http.get("/c/media/image/pictures.shared/a1")

    assert response.status_code == 401
    assert Fetches.count == 0


async def test_a_width_out_of_range_is_refused(site: Site) -> None:
    for width in ("0", "15", "4097", "100000", "wide", "-1"):
        response = await site.get(f"image/pictures.shared/a1?w={width}")
        assert response.status_code == 400, width
    assert Fetches.count == 0


async def test_a_guest_reads_a_library_s_detail_and_home(site: Site) -> None:
    detail = await site.hub.call(
        "pictures.shared", "media.library.detail", {"item": "pictures.shared:p1"}, GUEST
    )
    home = await site.hub.call("pictures.shared", "media.library.home", caller=GUEST)

    assert isinstance(detail, MediaDetail)
    assert detail.item.backdrop == "p1"
    assert (detail.overview, detail.year, detail.sections) == ("A sunset", 2024, ())
    latest = (picture("pictures.shared", "p1"), picture("pictures.shared", "p2"))
    assert home == (MediaSection(id="latest", title="Latest", items=latest),)
    with pytest.raises(PermissionDenied):
        await site.hub.call("pictures.private", "media.library.home", caller=GUEST)


def test_widths_round_up_to_a_few_sizes() -> None:
    assert [image_width(w) for w in (None, 16, 160, 161, 1280, 4096)] == [
        None,
        160,
        160,
        320,
        1280,
        1280,
    ]


def test_the_cache_drops_the_least_recently_used_image_at_its_byte_limit() -> None:
    cache = ImageCache(max_bytes=40)
    cache.put(("l", "a", None), Image(b"a" * 10, "image/jpeg"))
    cache.put(("l", "b", None), Image(b"b" * 10, "image/jpeg"))
    cache.put(("l", "c", None), Image(b"c" * 10, "image/jpeg"))
    cache.get(("l", "a", None))
    cache.put(("l", "d", None), Image(b"d" * 10, "image/jpeg"))
    cache.put(("l", "e", None), Image(b"e" * 10, "image/jpeg"))

    kept = [ref for ref in "abcde" if cache.get(("l", ref, None)) is not None]
    assert kept == ["a", "c", "d", "e"]


def test_the_cache_keeps_no_image_over_a_quarter_of_its_limit() -> None:
    cache = ImageCache(max_bytes=40)
    cache.put(("l", "small", None), Image(b"s" * 10, "image/jpeg"))
    cache.put(("l", "large", None), Image(b"l" * 11, "image/jpeg"))

    assert cache.get(("l", "small", None)) is not None
    assert cache.get(("l", "large", None)) is None


async def test_a_second_media_connection_refuses_while_another_runs(site: Site) -> None:
    # Each would run its own go2rtc on the same ports.
    supervisor = site.hub.supervisor
    await supervisor.add("media", {}, connection="media_2")
    await site.hub.until_status("media_2", "error")

    assert (await supervisor.get("media_2")).problem == (
        "only one media connection can run, and media is on"
    )
    assert await site.hub.status("media") == "running"
    await supervisor.set_enabled("media", False)
    await site.hub.until_status("media_2", "running")
    await supervisor.set_enabled("media", True)
    await site.hub.until_status("media", "error")
    assert await site.hub.status("media_2") == "running"
