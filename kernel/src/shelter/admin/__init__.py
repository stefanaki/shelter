"""The kernel's own operations (§5.3): `connections.*`, `clients.*` and `pairing.*`. They are
owner-only, no agent tools, and their target is their namespace."""

from collections.abc import Mapping

from shelter_core import OperationSpec, connection_operations

from shelter.admin.clients import ClientOps, PairingOps
from shelter.admin.connections import ConnectionOps
from shelter.auth import PairedClients, Pairing
from shelter.sessions import View
from shelter.supervisor import Supervisor

__all__ = ["add_admin_operations", "admin_operation_specs"]

# The class of each namespace's handlers.
_HANDLERS: Mapping[str, type] = {
    "connections": ConnectionOps,
    "clients": ClientOps,
    "pairing": PairingOps,
}


def add_admin_operations(
    supervisor: Supervisor, view: View, clients: PairedClients, pairing: Pairing
) -> None:
    operations = supervisor.operations
    operations.add_kernel("connections", ConnectionOps(supervisor, view))
    operations.add_kernel("clients", ClientOps(clients))
    operations.add_kernel("pairing", PairingOps(pairing))


def admin_operation_specs() -> dict[str, OperationSpec]:
    """The kernel's operations by id, read from their classes: no hub runs them."""
    specs: dict[str, OperationSpec] = {}
    for namespace, handlers in _HANDLERS.items():
        specs |= connection_operations(handlers, namespace)
    return specs
