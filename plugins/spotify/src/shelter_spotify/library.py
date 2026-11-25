"""An account's library through the Web API: browsing, searching, its home, and what it
has saved."""

import asyncio
from collections.abc import Sequence

import httpx
from shelter_core import (
    InvalidArguments,
    NotFound,
    OperationFailed,
    OperationTimeout,
    describe_error,
)
from shelter_media import Image, MediaItem, MediaKind, MediaPage, MediaSection

from shelter_spotify.items import (
    FOLDERS,
    IMAGE_REF,
    URI,
    Items,
    in_context,
    liked_context,
    track_uri,
    uri_id,
)
from shelter_spotify.models import (
    Album,
    Contains,
    Page,
    Playlist,
    PlaylistEntry,
    SavedAlbum,
    SavedTrack,
    SearchResult,
    Track,
    User,
)
from shelter_spotify.tasks import side_by_side
from shelter_spotify.webapi import WebApi

PAGE = 50
SHELF = 20
SEARCH_PAGE = 10  # Development Mode's maximum
HOME = ("recent", "playlists", "albums", "liked")
CONTAINS = 40  # URIs per /me/library call
SAVABLE = ("spotify:track:", "spotify:album:")
SAVE_SCOPE = "user-library-modify"
# What a search finds, by kind, as the Web API's types.
SEARCH_TYPES: tuple[MediaKind, ...] = ("artist", "album", "playlist", "track")
IMAGES = "https://i.scdn.co/image"
IMAGE_TIMEOUT = 10.0


class AccountLibrary:
    """One account's library as the pages of one library entity, `source`. `http` fetches
    its artwork, which needs no login."""

    def __init__(self, api: WebApi, http: httpx.AsyncClient, source: str, title: str) -> None:
        self.api = api
        self._http = http
        self.items = Items(source)
        self._source = source
        self._title = title
        self._me: User | None = None

    async def me(self, *, again: bool = False) -> User:
        """The account; asked once, or again after a new login."""
        if self._me is None or again:
            self._me = await self.api.get(User, "/me")
        return self._me

    def root(self) -> MediaPage:
        folders = tuple(self.items.folder(name) for name in FOLDERS)
        return MediaPage(source=self._source, title=self._title, items=folders)

    async def home(self) -> tuple[MediaSection, ...]:
        """The folders' first items as shelves; a shelf's node browses its folder."""
        async with side_by_side() as group:
            asked = [group.create_task(self._folder(name, 0, SHELF)) for name in HOME]
        found = [task.result() for task in asked]
        return tuple(
            MediaSection(
                id=name,
                title=FOLDERS[name],
                items=tuple(shown),
                node=f"{self._source}:folder:{name}",
            )
            for name, (shown, _, _) in zip(HOME, found, strict=True)
            if shown
        )

    async def browse(self, native: str, node: str, offset: int) -> MediaPage:
        if native.startswith("folder:"):
            name = native.removeprefix("folder:")
            title = FOLDERS.get(name)
            if title is None:
                raise NotFound(f"no folder {name!r}")
            shown, more, total = await self._folder(name, offset, PAGE)
            return self._page(shown, node, title, _next(more, offset), total)
        found = URI.match(native)
        if found is None or found.group(1) == "track":
            raise InvalidArguments(f"{native!r} can't be browsed")
        kind, spotify_id = found.group(1), uri_id(native)
        if kind == "playlist":
            shown, more = await self.playlist_tracks(native, offset)
            return self._page(shown, node, None, _next(more, offset))
        if kind == "album":
            paged = {"limit": PAGE, "offset": offset}
            async with side_by_side() as group:
                asked = group.create_task(self.api.get(Album, f"/albums/{spotify_id}"))
                listed = group.create_task(
                    self.api.get(Page[Track], f"/albums/{spotify_id}/tracks", paged)
                )
            album, tracks = asked.result(), listed.result()
            # An album's tracks come without the album, so without its cover.
            with_album = [t.model_copy(update={"album": album}) for t in tracks.items]
            shown = [self.items.track(t, in_context(native, t.uri)) for t in with_album]
            return self._page(shown, node, album.name, _next(tracks.next is not None, offset))
        shown, more = await self.artist_albums(spotify_id, offset)
        return self._page(shown, node, None, _next(more, offset))

    async def playlist_tracks(self, context: str, offset: int) -> tuple[list[MediaItem], bool]:
        """A page of a playlist's tracks, to play in it; and whether there are more."""
        entries = await self.api.get(
            Page[PlaylistEntry],
            f"/playlists/{uri_id(context)}/items",
            {"limit": PAGE, "offset": offset},
        )
        tracks = [e.content for e in entries.items]
        shown = [
            self.items.track(t, in_context(context, t.uri))
            for t in tracks
            if t is not None and t.uri.startswith("spotify:track:")
        ]
        return shown, entries.next is not None

    async def artist_albums(self, spotify_id: str, offset: int) -> tuple[list[MediaItem], bool]:
        albums = await self.api.get(
            Page[Album],
            f"/artists/{spotify_id}/albums",
            {"limit": PAGE, "offset": offset, "include_groups": "album,single"},
        )
        return [self.items.album(a) for a in albums.items], albums.next is not None

    async def _folder(
        self, name: str, offset: int, limit: int
    ) -> tuple[list[MediaItem], bool, int | None]:
        """A page of a folder's items, whether there are more, and how many in all."""
        paged = {"limit": limit, "offset": offset}
        if name == "playlists":
            me = await self.me()
            playlists = await self.api.get(Page[Playlist], "/me/playlists", paged)
            shown = [self.items.playlist(p, me) for p in playlists.items]
            return shown, playlists.next is not None, playlists.total
        if name == "albums":
            saved = await self.api.get(Page[SavedAlbum], "/me/albums", paged)
            shown = [self.items.album(s.album, saved=True) for s in saved.items]
            return shown, saved.next is not None, saved.total
        if name == "liked":
            liked = liked_context(await self.me())
            tracks = await self.api.get(Page[SavedTrack], "/me/tracks", paged)
            shown = [
                self.items.track(s.track, in_context(liked, s.track.uri), saved=True)
                for s in tracks.items
            ]
            return shown, tracks.next is not None, tracks.total
        # Recently played pages by time, not offset: one page.
        recent = await self.api.get(Page[SavedTrack], "/me/player/recently-played", {"limit": PAGE})
        return _unique([self.items.track(s.track) for s in recent.items])[:limit], False, None

    async def search(
        self, query: str, offset: int, kinds: tuple[MediaKind, ...] | None
    ) -> MediaPage:
        types = [kind for kind in SEARCH_TYPES if kinds is None or kind in kinds]
        if not types:
            return self._page([], None, query, total=0)
        me = await self.me()
        params = {
            "q": query,
            "type": ",".join(types),
            "limit": SEARCH_PAGE,
            "offset": offset,
        }
        result = await self.api.get(SearchResult, "/search", params)
        shown: list[MediaItem] = []
        if result.artists:
            shown += [self.items.artist(a) for a in result.artists.items]
        if result.albums:
            shown += [self.items.album(a) for a in result.albums.items]
        if result.playlists:
            shown += [self.items.playlist(p, me) for p in result.playlists.items]
        if result.tracks:
            shown += [self.items.track(t) for t in result.tracks.items]
        blocks = [b for b in (result.artists, result.albums, result.playlists, result.tracks) if b]
        more = any(block.next for block in blocks)
        # Each kind has a total of its own; several have none for the whole page.
        total = blocks[0].total if len(types) == 1 and blocks else None
        return self._page(shown, None, query, str(offset + SEARCH_PAGE) if more else None, total)

    # -- saved --

    async def with_saved(self, shown: Sequence[MediaItem]) -> list[MediaItem]:
        """The items, with their tracks and albums marked saved or not."""
        uris = [self._uri(item) for item in shown]
        asked = list(dict.fromkeys(u for u in uris if u.startswith(SAVABLE)))
        chunks = [asked[i : i + CONTAINS] for i in range(0, len(asked), CONTAINS)]
        async with side_by_side() as group:
            asked_chunks = [
                group.create_task(
                    self.api.get(Contains, "/me/library/contains", {"uris": ",".join(chunk)})
                )
                for chunk in chunks
            ]
        answers = [task.result() for task in asked_chunks]
        flags: dict[str, bool] = {}
        for chunk, answer in zip(chunks, answers, strict=True):
            if len(answer.root) != len(chunk):
                raise OperationFailed("Spotify sent an unexpected answer to /me/library/contains")
            flags |= dict(zip(chunk, answer.root, strict=True))
        return [
            item.model_copy(update={"saved": flags[uri]}) if uri in flags else item
            for item, uri in zip(shown, uris, strict=True)
        ]

    async def save(self, native: str, saved: bool) -> None:
        uri = track_uri(native)
        if not uri.startswith(SAVABLE) or URI.match(uri) is None:
            raise InvalidArguments("only Spotify tracks and albums can be saved")
        if SAVE_SCOPE in self.api.missing_scopes:
            raise InvalidArguments(
                "the Spotify account was connected before saving was possible: connect it again"
            )
        await self.api.send("PUT" if saved else "DELETE", "/me/library", {"uris": uri})

    # -- artwork --

    async def image(self, ref: str) -> Image:
        """The artwork `ref`. Spotify has a few fixed sizes; the items name the one near a
        cover's."""
        if not IMAGE_REF.match(ref):
            raise NotFound(f"no image {ref!r}")
        try:
            async with asyncio.timeout(IMAGE_TIMEOUT):
                response = await self._http.get(f"{IMAGES}/{ref}")
        except TimeoutError:
            raise OperationTimeout(
                f"Spotify's images did not answer in {IMAGE_TIMEOUT:g} s"
            ) from None
        except httpx.HTTPError as err:
            raise OperationFailed(
                f"Spotify's images cannot be reached: {describe_error(err)}"
            ) from err
        if response.status_code == 404:
            raise NotFound(f"no image {ref!r}")
        if not response.is_success:
            raise OperationFailed(f"Spotify's images answered {response.status_code}")
        content_type = response.headers.get("content-type", "image/jpeg").split(";")[0].strip()
        return Image(response.content, content_type)

    def _uri(self, item: MediaItem) -> str:
        return track_uri(item.id.removeprefix(f"{self._source}:"))

    def _page(
        self,
        shown: list[MediaItem],
        node: str | None,
        title: str | None,
        nxt: str | None = None,
        total: int | None = None,
    ) -> MediaPage:
        return MediaPage(
            source=self._source, node=node, title=title, items=tuple(shown), next=nxt, total=total
        )


def _next(more: bool, offset: int) -> str | None:
    return str(offset + PAGE) if more else None


def _unique(shown: list[MediaItem]) -> list[MediaItem]:
    seen: set[str] = set()
    out: list[MediaItem] = []
    for item in shown:
        if item.id not in seen:
            seen.add(item.id)
            out.append(item)
    return out
