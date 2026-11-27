from shelter_core import Plugin

from shelter_tapo.connection import Tapo
from shelter_tapo.light import Light
from shelter_tapo.plug import Plug
from shelter_tapo.suggest import SUGGEST

PLUGIN = Plugin(
    "tapo",
    "TP-Link Tapo",
    Tapo,
    types=[Light, Plug],
    guidance=(
        "Tapo lights change with tapo.light.set. A running effect overrides color and "
        "brightness; to go back to a plain light, set a color or a color_temp. "
        "Tapo plugs report power and energy, with history in tapo.plug.power_history and "
        "tapo.plug.energy_history. A plug with kept_on runs things that must not lose "
        "power: never try to switch it off."
    ),
    suggest=SUGGEST,
    # A broadcast, probes of the given hosts, then a login and a read of each device.
    start_timeout=60.0,
)
