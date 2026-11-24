from shelter_core import Plugin

from shelter_tapo.connection import Tapo
from shelter_tapo.entities import Light

PLUGIN = Plugin(
    "tapo",
    "TP-Link Tapo",
    Tapo,
    types=[Light],
    guidance=(
        "Tapo lights change with tapo.light.set. A running effect overrides color and "
        "brightness; to go back to a plain light, set a color or a color_temp."
    ),
    # A broadcast, probes of the given hosts, then a login and a read of each device.
    start_timeout=60.0,
)
