"""The notify plugin, shipped with the hub: Web Push to owners' phones (§6.4)."""

from shelter_core import Plugin

from shelter.notify.connection import Notify
from shelter.notify.settings import NotifySettings

__all__ = ["PLUGIN", "Notify", "NotifySettings"]

PLUGIN = Plugin(
    "notify",
    "Notifications",
    Notify,
    single=True,
    guidance=(
        "notify.push sends a notification to the owners' phones now; it cannot schedule "
        "one. For later or repeated ones, make an automation with a notify.push step."
    ),
)
