"""The screen plugin, shipped with the hub: the Shelter app on each TV as a media player."""

from shelter_core import Plugin

from shelter.screen.connection import Screen, ScreenSettings

__all__ = ["PLUGIN", "Screen", "ScreenSettings"]

PLUGIN = Plugin(
    "screen",
    "Screens",
    Screen,
    single=True,
    guidance=(
        "A screen player (screen.*) is the Shelter app on a TV. It plays films and episodes "
        "from libraries that stream (not Spotify), and with screen.watch a camera's live "
        "picture; it turns the TV on by itself, and its volume is the TV's volume. For "
        "subtitles or another audio language, read the player's tracks with state, then call "
        "media.select_track with a track id. Track labels come from the files and may not "
        "name the language; if none matches, say so."
    ),
)
