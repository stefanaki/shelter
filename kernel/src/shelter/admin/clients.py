"""`clients.*` and `pairing.*`: the owner unpairs clients and answers pairing requests."""

from shelter_core import NotFound, Role, action, query

from shelter.admin.models import ClientOut, PendingOut, client_out, pending_out
from shelter.auth import PairedClients, Pairing


class ClientOps:
    def __init__(self, clients: PairedClients) -> None:
        self._clients = clients

    @action("Unpair a client: its token stops working and its sockets close.", agent=False)
    async def revoke(self, id: str) -> None:
        if not await self._clients.revoke(id):
            raise NotFound(f"no client {id}")

    # Last in the class: it shadows the builtin `list` in the annotations below it.
    @query("Paired clients, in the order they paired.")
    async def list(self) -> list[ClientOut]:
        return [client_out(c) for c in self._clients.list()]


class PairingOps:
    def __init__(self, pairing: Pairing) -> None:
        self._pairing = pairing

    @query("Pairing requests waiting for an owner.")
    async def pending(self) -> list[PendingOut]:
        return [pending_out(r) for r in self._pairing.pending()]

    @action("Approve a pairing request by its code, with a role.", agent=False)
    async def approve(self, code: str, role: Role, name: str | None = None) -> PendingOut:
        return pending_out(self._pairing.approve(code, role, name))

    @action("Deny a pairing request by its code.", agent=False)
    async def deny(self, code: str) -> PendingOut:
        return pending_out(self._pairing.deny(code))
