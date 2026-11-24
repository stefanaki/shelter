from shelter_core import Plugin

from shelter_notify.connection import Notify
from shelter_notify.models import PushMessage

PLUGIN = Plugin(
    "notify",
    "Notifications",
    Notify,
    models=[PushMessage],
    guidance=(
        "notify.push sends a notification to the owners' phones now; it cannot schedule "
        "one. For later or repeated ones, make an automation with a notify.push step."
    ),
)
