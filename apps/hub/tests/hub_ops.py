"""The hub's own operations on a test supervisor, with a real view of its connections."""

import time

from shelter.admin import add_admin_operations
from shelter.auth import Pairing
from shelter.sessions import View
from supervision import Hub


def add_hub_operations(hub: Hub, pairing: Pairing | None = None) -> None:
    view = View(
        plugins=hub.supervisor.installed(),
        supervisor=hub.supervisor,
        registry=hub.registry,
        uis=hub.supervisor.uis,
    )
    add_admin_operations(hub.supervisor, view, hub.clients, pairing or Pairing(time.time))
