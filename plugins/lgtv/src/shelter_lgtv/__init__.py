from shelter_core import Plugin

from shelter_lgtv.connection import LgTv
from shelter_lgtv.entities import Television

PLUGIN = Plugin(
    "lgtv",
    "LG webOS TV",
    LgTv,
    types=[Television],
    guidance=(
        "media.tv.remote acts on whatever app is on the TV's screen. A film started with "
        "media.player.play is controlled through its media player instead. media.tv.open "
        "takes one of the app or input ids its parameters list."
    ),
    # The first connect, under its own shorter timeout, then the store.
    start_timeout=20.0,
)
