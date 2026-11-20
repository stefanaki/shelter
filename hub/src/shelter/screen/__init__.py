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
        "from libraries that stream (not Spotify), turns the TV on by itself, and its volume "
        "is the TV's volume. For subtitles or another audio language, take a track id from "
        "the player's tracks in the home snapshot and call media.select_track. Track labels "
        "come from the files and may not name the language; if none matches, say so."
    ),
)
