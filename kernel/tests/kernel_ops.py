"""The kernel's own operations on a test supervisor, with a real view of its connections."""

import time

from shelter.admin import add_admin_operations
from shelter.auth import Pairing
from shelter.sessions import View
from supervision import Kernel


def add_kernel_operations(kernel: Kernel, pairing: Pairing | None = None) -> None:
    view = View(
        plugins=kernel.supervisor.installed(),
        supervisor=kernel.supervisor,
        registry=kernel.registry,
        uis=kernel.supervisor.uis,
    )
    add_admin_operations(kernel.supervisor, view, kernel.clients, pairing or Pairing(time.time))
