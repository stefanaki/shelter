from shelter_core import Plugin

from shelter_spotify.connection import Spotify
from shelter_spotify.entities import SpotifyLibrary, SpotifyPlayer

PLUGIN = Plugin(
    "spotify",
    "Spotify",
    Spotify,
    types=[SpotifyLibrary, SpotifyPlayer],
    guidance=(
        "Music. Its items play only on Spotify players. Playing an album, playlist or "
        "artist plays all of it; a track found inside one continues with the rest. "
        "Playlists the person only follows can be played, but their tracks can't be listed. "
        "Search returns at most 10 results per type. spotify.player.queue lists what plays "
        "next; media.player.shuffle, media.player.repeat and spotify.player.add_to_queue "
        "change it. spotify.library.save adds a track or album to the account's library."
    ),
)
