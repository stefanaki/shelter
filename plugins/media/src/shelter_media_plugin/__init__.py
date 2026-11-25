from shelter_core import Plugin

from shelter_media_plugin.connection import Media

PLUGIN = Plugin(
    "media",
    "Media",
    Media,
    guidance=(
        "A stream source that is no library is a live picture: a camera or a screen. To let "
        "the person see it, show it; you cannot see the picture yourself."
    ),
)
