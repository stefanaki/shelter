"""The `pairing` channel: owners see the pending pairing requests as they change (§5.5)."""

from shelter_core import Body, ChannelClient

from shelter.auth import Pairing
from shelter.wire import PairingNotice, pending_out

PAIRING_CHANNEL = "pairing"


class PairingChannel:
    """Sends every pending request to an owner when it opens the channel, and again to every
    owner on each change. Guests get nothing."""

    def __init__(self, pairing: Pairing) -> None:
        self._pairing = pairing
        self._owners: set[ChannelClient] = set()

    def opened(self, client: ChannelClient, hello: Body) -> None:
        if client.role == "owner":
            self._owners.add(client)
            client.send(PAIRING_CHANNEL, self._notice())

    def message(self, client: ChannelClient, msg: Body) -> None:
        pass

    def closed(self, client: ChannelClient) -> None:
        self._owners.discard(client)

    def changed(self) -> None:
        notice = self._notice()
        for owner in self._owners:
            owner.send(PAIRING_CHANNEL, notice)

    def _notice(self) -> Body:
        pending = [pending_out(r) for r in self._pairing.pending()]
        return PairingNotice(pending=pending).model_dump(mode="json")
