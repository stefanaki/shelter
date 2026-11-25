from shelter_core import Plugin

from shelter_media_plugin.connection import Media
from shelter_media_plugin.screen.entity import ScreenPlayer
from shelter_media_plugin.screen.messages import MODELS

PLUGIN = Plugin(
    "media",
    "Media",
    Media,
    types=[ScreenPlayer],
    models=MODELS,
    guidance=(
        "A stream source that is no library is a live picture: a camera or a screen. To let "
        "the person see it, show it; you cannot see the picture yourself. A screen player "
        "(media.screen) is the Shelter app on a TV. It plays films and episodes from "
        "libraries that stream (not Spotify), and a camera's live picture when given the "
        "camera's entity id; it turns the TV on by itself, and its volume is the TV's volume. "
        "For subtitles or another audio language, read the player's tracks with state, then "
        "call media.player.select_track with a track id. Track labels come from the files and "
        "may not name the language; if none matches, say so."
    ),
)
