"""The kernel's own operations (§5.3): `connections.*`, `clients.*` and `pairing.*`. They are
owner-only, no agent tools, and their target is their namespace."""

from collections.abc import Sequence

from shelter_core import Plugin

from shelter.admin.clients import ClientOps, PairingOps
from shelter.admin.connections import ConnectionOps
from shelter.auth import PairedClients, Pairing
from shelter.supervisor import Supervisor

__all__ = ["add_admin_operations"]


def add_admin_operations(
    supervisor: Supervisor,
    plugins: Sequence[Plugin],
    clients: PairedClients,
    pairing: Pairing,
) -> None:
    """Add the kernel's operations to the supervisor's. `plugins` are the installed ones,
    as the supervisor has them."""
    operations = supervisor.operations
    operations.add_kernel("connections", ConnectionOps(plugins, supervisor))
    operations.add_kernel("clients", ClientOps(clients))
    operations.add_kernel("pairing", PairingOps(pairing))
