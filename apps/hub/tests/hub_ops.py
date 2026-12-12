import time

from shelter.admin import add_admin_operations
from shelter.auth import Pairing
from shelter.sessions import View
from supervision import SupervisedHub


def add_hub_operations(hub: SupervisedHub, pairing: Pairing | None = None) -> None:
    view = View(
        plugins=hub.supervisor.installed(),
        supervisor=hub.supervisor,
        registry=hub.registry,
        uis=hub.uis,
    )
    add_admin_operations(
        hub.operations, hub.supervisor, view, hub.clients, pairing or Pairing(time.time)
    )
