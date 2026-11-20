"""The streams plugin, shipped with the hub: go2rtc serves every published stream (§6.2)."""

from shelter_core import Plugin

from shelter.streams.connection import StreamsConnection
from shelter.streams.settings import StreamsSettings

__all__ = ["PLUGIN", "StreamsConnection", "StreamsSettings"]

PLUGIN = Plugin(
    "streams",
    "Streams",
    StreamsConnection,
    single=True,
    # The encoder test runs ffmpeg up to twice.
    start_timeout=60.0,
    guidance=(
        "A video entity is a live picture: a camera or a screen. To let the person see it, "
        "show it; you cannot see the picture yourself."
    ),
)
