"""Spotify objects as media items, and the native ids and image refs the plugin hands out.

Native ids (after `<source entity id>:`):

    folder:playlists | folder:liked | folder:albums | folder:recent
    spotify:playlist:<id> | spotify:album:<id> | spotify:artist:<id> | spotify:track:<id>
    <context uri>|<track uri>      a track inside a playlist or album: plays the context from it

An image ref is the id in an `i.scdn.co/image/<id>` URL; the hub fetches artwork by it.

`MediaItem.saved` is set on tracks and albums where the plugin knows it: in a detail, and in
the Liked songs and Saved albums folders. Elsewhere it is None.
"""

import re

from shelter_core.media import MediaItem, MediaKind

from shelter_spotify.models import Album, Artist, Image, Named, Playlist, Track, User

FOLDERS: dict[str, str] = {
    "playlists": "Your playlists",
    "liked": "Liked songs",
    "albums": "Saved albums",
    "recent": "Recently played",
}
IMAGE_REF = re.compile(r"^[0-9a-f]{20,64}$")
URI = re.compile(r"^spotify:(track|album|playlist|artist):[0-9A-Za-z]{10,40}$")
COVER_WIDTH = 300


def uri_id(uri: str) -> str:
    return uri.rsplit(":", 1)[-1]


def track_uri(native: str) -> str:
    """The URI a native id plays: a track inside a context is the track."""
    return native.partition("|")[2] or native


def in_context(context: str | None, uri: str) -> str:
    """A track's native id: `<context>|<track>` when it plays inside a context."""
    return f"{context}|{uri}" if context and context != uri else uri


def liked_context(me: User) -> str:
    """The context URI of the account's liked songs."""
    return f"spotify:user:{me.id}:collection"


def image_ref(url: str | None) -> str | None:
    if not url:
        return None
    ref = url.rsplit("/", 1)[-1]
    return ref if IMAGE_REF.match(ref) else None


def cover(images: list[Image] | None) -> str | None:
    """The image closest to a cover's size."""
    if not images:
        return None
    best = min(images, key=lambda i: abs((i.width or COVER_WIDTH) - COVER_WIDTH))
    return image_ref(best.url)


def _names(named: list[Named] | None) -> str:
    return ", ".join(n.name for n in named or () if n.name)


class Items:
    """Makes the media items of one source entity."""

    def __init__(self, source: str) -> None:
        self.source = source

    def make(
        self,
        native: str,
        kind: MediaKind,
        title: str,
        *,
        subtitle: str | None = None,
        image: str | None = None,
        duration: float | None = None,
        playable: bool = True,
        browsable: bool = False,
        saved: bool | None = None,
    ) -> MediaItem:
        return MediaItem(
            id=f"{self.source}:{native}",
            source=self.source,
            kind=kind,
            title=title or "?",
            subtitle=subtitle,
            image=image,
            duration=duration,
            playable=playable,
            browsable=browsable,
            saved=saved,
        )

    def folder(self, name: str) -> MediaItem:
        return self.make(f"folder:{name}", "folder", FOLDERS[name], playable=False, browsable=True)

    def track(
        self, track: Track, native: str | None = None, *, saved: bool | None = None
    ) -> MediaItem:
        album = track.album
        return self.make(
            native or track.uri,
            "track",
            track.name,
            subtitle=_names(track.artists) or (album.name if album else None) or None,
            image=cover(album.images if album else None),
            duration=track.duration_ms / 1000 if track.duration_ms else None,
            saved=saved,
        )

    def album(self, album: Album, *, saved: bool | None = None) -> MediaItem:
        return self.make(
            album.uri,
            "album",
            album.name,
            subtitle=_names(album.artists) or None,
            image=cover(album.images),
            browsable=True,
            saved=saved,
        )

    def artist(self, artist: Artist) -> MediaItem:
        return self.make(
            artist.uri, "artist", artist.name, image=cover(artist.images), browsable=True
        )

    def playlist(self, playlist: Playlist, me: User) -> MediaItem:
        owner = playlist.owner
        # Development Mode lists the tracks only of the account's own or collaborative ones.
        listable = (owner is not None and owner.id == me.id) or playlist.collaborative
        return self.make(
            playlist.uri,
            "playlist",
            playlist.name,
            subtitle=owner.display_name if owner else None,
            image=cover(playlist.images),
            browsable=listable,
        )
