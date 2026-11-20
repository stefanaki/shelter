"""Browsing and searching an account's library through the Web API."""

import asyncio

from shelter_core import InvalidArguments, NotFound
from shelter_core.media import MediaItem, MediaPage

from shelter_spotify.items import FOLDERS, URI, Items, in_context, liked_context, uri_id
from shelter_spotify.models import (
    Album,
    Page,
    Playlist,
    PlaylistEntry,
    SavedAlbum,
    SavedTrack,
    SearchResult,
    Track,
    User,
)
from shelter_spotify.webapi import WebApi

PAGE = 50
SEARCH_PAGE = 10  # Development Mode's maximum


class Library:
    """One account's library as the pages of one `media_source` entity."""

    def __init__(self, api: WebApi, source: str, title: str) -> None:
        self._api = api
        self._items = Items(source)
        self._source = source
        self._title = title
        self._me: User | None = None

    async def me(self, *, again: bool = False) -> User:
        """The account; asked once, or again after a new login."""
        if self._me is None or again:
            self._me = await self._api.get(User, "/me")
        return self._me

    def root(self) -> MediaPage:
        folders = tuple(self._items.folder(name) for name in FOLDERS)
        return MediaPage(source=self._source, title=self._title, items=folders)

    async def browse(self, native: str, node: str, offset: int) -> MediaPage:
        if native.startswith("folder:"):
            return await self._folder(native.removeprefix("folder:"), node, offset)
        found = URI.match(native)
        if found is None or found.group(1) == "track":
            raise InvalidArguments(f"{native!r} can't be browsed")
        kind, spotify_id = found.group(1), uri_id(native)
        paged = {"limit": PAGE, "offset": offset}
        if kind == "playlist":
            entries = await self._api.get(
                Page[PlaylistEntry], f"/playlists/{spotify_id}/items", paged
            )
            tracks = [e.content for e in entries.items]
            shown = [
                self._items.track(t, in_context(native, t.uri))
                for t in tracks
                if t is not None and t.uri.startswith("spotify:track:")
            ]
            return self._page(shown, node, None, _next(entries, offset))
        if kind == "album":
            async with asyncio.TaskGroup() as group:
                asked = group.create_task(self._api.get(Album, f"/albums/{spotify_id}"))
                listed = group.create_task(
                    self._api.get(Page[Track], f"/albums/{spotify_id}/tracks", paged)
                )
            album, tracks = asked.result(), listed.result()
            # An album's tracks come without the album, so without its cover.
            with_album = [t.model_copy(update={"album": album}) for t in tracks.items]
            shown = [self._items.track(t, in_context(native, t.uri)) for t in with_album]
            return self._page(shown, node, album.name, _next(tracks, offset))
        albums = await self._api.get(
            Page[Album],
            f"/artists/{spotify_id}/albums",
            paged | {"include_groups": "album,single"},
        )
        shown = [self._items.album(a) for a in albums.items]
        return self._page(shown, node, None, _next(albums, offset))

    async def _folder(self, name: str, node: str, offset: int) -> MediaPage:
        title = FOLDERS.get(name)
        if title is None:
            raise NotFound(f"no folder {name!r}")
        paged = {"limit": PAGE, "offset": offset}
        if name == "playlists":
            me = await self.me()
            playlists = await self._api.get(Page[Playlist], "/me/playlists", paged)
            shown = [self._items.playlist(p, me) for p in playlists.items]
            return self._page(shown, node, title, _next(playlists, offset))
        if name == "albums":
            saved = await self._api.get(Page[SavedAlbum], "/me/albums", paged)
            shown = [self._items.album(s.album) for s in saved.items]
            return self._page(shown, node, title, _next(saved, offset))
        if name == "liked":
            liked = liked_context(await self.me())
            tracks = await self._api.get(Page[SavedTrack], "/me/tracks", paged)
            shown = [
                self._items.track(s.track, in_context(liked, s.track.uri)) for s in tracks.items
            ]
            return self._page(shown, node, title, _next(tracks, offset))
        # Recently played pages by time, not offset: one page.
        recent = await self._api.get(
            Page[SavedTrack], "/me/player/recently-played", {"limit": PAGE}
        )
        return self._page(_unique([self._items.track(s.track) for s in recent.items]), node, title)

    async def search(self, query: str, offset: int) -> MediaPage:
        me = await self.me()
        params = {
            "q": query,
            "type": "artist,album,playlist,track",
            "limit": SEARCH_PAGE,
            "offset": offset,
        }
        result = await self._api.get(SearchResult, "/search", params)
        shown: list[MediaItem] = []
        if result.artists:
            shown += [self._items.artist(a) for a in result.artists.items]
        if result.albums:
            shown += [self._items.album(a) for a in result.albums.items]
        if result.playlists:
            shown += [self._items.playlist(p, me) for p in result.playlists.items]
        if result.tracks:
            shown += [self._items.track(t) for t in result.tracks.items]
        blocks = (result.artists, result.albums, result.playlists, result.tracks)
        more = any(block is not None and block.next for block in blocks)
        return self._page(shown, None, query, str(offset + SEARCH_PAGE) if more else None)

    def _page(
        self, shown: list[MediaItem], node: str | None, title: str | None, nxt: str | None = None
    ) -> MediaPage:
        return MediaPage(source=self._source, node=node, title=title, items=tuple(shown), next=nxt)


def _next[T](page: Page[T], offset: int) -> str | None:
    return str(offset + PAGE) if page.next else None


def _unique(shown: list[MediaItem]) -> list[MediaItem]:
    seen: set[str] = set()
    out: list[MediaItem] = []
    for item in shown:
        if item.id not in seen:
            seen.add(item.id)
            out.append(item)
    return out
