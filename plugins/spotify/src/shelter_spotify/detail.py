"""One item as its page shows it: an album's or a playlist's tracks, an artist's popular
tracks and albums, a track's album and artists.

The Web API has no top tracks in Development Mode; an artist's popular tracks are the first
tracks a search for the artist finds, which Spotify orders by popularity.
"""

import html
import re
from collections.abc import Sequence

from shelter_core import InvalidArguments
from shelter_media import MediaDetail, MediaItem, MediaSection

from shelter_spotify.items import URI, in_context, track_uri, uri_id
from shelter_spotify.library import SEARCH_PAGE, AccountLibrary
from shelter_spotify.models import Album, Artist, FullAlbum, Named, Playlist, SearchResult, Track
from shelter_spotify.tasks import side_by_side

TAG = re.compile(r"<[^>]*>")
# Only what the page shows: an own playlist's answer carries its first 100 tracks too.
PLAYLIST_FIELDS = "uri,name,description,images,owner(id,display_name),collaborative"


async def detail(library: AccountLibrary, native: str) -> MediaDetail:
    """The detail of an album, a playlist, an artist or a track (also one in a context)."""
    found = URI.match(track_uri(native))
    if found is None:
        raise InvalidArguments(f"{native!r} has no detail")
    spotify_id = uri_id(track_uri(native))
    match found.group(1):
        case "album":
            return await _album(library, spotify_id)
        case "playlist":
            return await _playlist(library, native, spotify_id)
        case "artist":
            return await _artist(library, spotify_id)
        case _:
            return await _track(library, native, spotify_id)


async def _album(library: AccountLibrary, spotify_id: str) -> MediaDetail:
    album = await library.api.get(FullAlbum, f"/albums/{spotify_id}")
    tracks = album.tracks.items if album.tracks else []
    # An album's tracks come without the album, so without its cover.
    plain = Album.model_validate(album.model_dump(exclude={"tracks"}))
    shown = [
        library.items.track(t.model_copy(update={"album": plain}), in_context(album.uri, t.uri))
        for t in tracks
    ]
    item, *marked = await library.with_saved([library.items.album(plain), *shown])
    artists = _artists(library, album.artists)
    return MediaDetail(
        item=item,
        year=_year(album.release_date),
        genres=tuple(album.genres or ()),
        sections=_sections(
            ("tracks", "Tracks", marked, item.id),
            ("artists", "Artists", artists, None),
        ),
        parents=tuple(artists[:1]),
    )


async def _playlist(library: AccountLibrary, native: str, spotify_id: str) -> MediaDetail:
    fields = {"fields": PLAYLIST_FIELDS}
    async with side_by_side() as group:
        asked_me = group.create_task(library.me())
        asked = group.create_task(library.api.get(Playlist, f"/playlists/{spotify_id}", fields))
    me, playlist = asked_me.result(), asked.result()
    item = library.items.playlist(playlist, me)
    tracks: list[MediaItem] = []
    if item.browsable:  # see Items.playlist: Spotify lists the tracks of only some
        listed, _ = await library.playlist_tracks(native, 0)
        tracks = await library.with_saved(listed)
    return MediaDetail(
        item=item,
        overview=_text(playlist.description),
        sections=_sections(("tracks", "Tracks", tracks, item.id)),
    )


async def _artist(library: AccountLibrary, spotify_id: str) -> MediaDetail:
    artist = await library.api.get(Artist, f"/artists/{spotify_id}")
    async with side_by_side() as group:
        listed = group.create_task(library.artist_albums(spotify_id, 0))
        found = group.create_task(_popular(library, artist))
    (albums, _), popular = listed.result(), found.result()
    marked = await library.with_saved([*popular, *albums])
    item = library.items.artist(artist)
    return MediaDetail(
        item=item,
        genres=tuple(artist.genres or ()),
        sections=_sections(
            ("top", "Popular", marked[: len(popular)], None),
            ("albums", "Albums", marked[len(popular) :], item.id),
        ),
    )


async def _popular(library: AccountLibrary, artist: Artist) -> list[MediaItem]:
    name = artist.name.replace('"', "")
    if not name:
        return []
    params = {"q": f'artist:"{name}"', "type": "track", "limit": SEARCH_PAGE}
    result = await library.api.get(SearchResult, "/search", params)
    found = result.tracks.items if result.tracks else []
    by_artist = [t for t in found if any(a.uri == artist.uri for a in t.artists or ())]
    return [library.items.track(t) for t in by_artist]


async def _track(library: AccountLibrary, native: str, spotify_id: str) -> MediaDetail:
    track = await library.api.get(Track, f"/tracks/{spotify_id}")
    album = [library.items.album(track.album)] if track.album else []
    item, *marked = await library.with_saved([library.items.track(track, native), *album])
    artists = _artists(library, track.artists)
    return MediaDetail(
        item=item,
        year=_year(track.album.release_date if track.album else None),
        sections=_sections(
            ("album", "Album", marked, None),
            ("artists", "Artists", artists, None),
        ),
        parents=(*artists[:1], *marked),
    )


def _artists(library: AccountLibrary, named: list[Named] | None) -> list[MediaItem]:
    return [
        library.items.artist(Artist(uri=n.uri, name=n.name))
        for n in named or ()
        if n.uri.startswith("spotify:artist:")
    ]


def _sections(
    *found: tuple[str, str, Sequence[MediaItem], str | None],
) -> tuple[MediaSection, ...]:
    return tuple(
        MediaSection(id=key, title=title, items=tuple(shown), node=node)
        for key, title, shown, node in found
        if shown
    )


def _year(release_date: str | None) -> int | None:
    year = (release_date or "")[:4]
    return int(year) if year.isdigit() else None


def _text(description: str | None) -> str | None:
    """A playlist's description as plain text: Spotify links names inside it."""
    text = html.unescape(TAG.sub("", description or "")).strip()
    return text or None
