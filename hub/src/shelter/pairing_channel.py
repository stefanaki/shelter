"""The `pairing` channel: owners see the pending pairing requests as they change (§5.5)."""

from shelter_core import Body, ChannelClient

from shelter.auth import Pairing
from shelter.channels import Channels
from shelter.wire import PairingNotice, pending_out

PAIRING_CHANNEL = "pairing"


class PairingChannel:
    """Sends every pending request to an owner when it opens the channel, and again to every
    owner on each change. Guests get nothing."""

    def __init__(self, pairing: Pairing, channels: Channels) -> None:
        self._pairing = pairing
        self._channels = channels

    def opened(self, client: ChannelClient, hello: Body) -> None:
        if client.role == "owner":
            client.send(PAIRING_CHANNEL, self._notice())

    def message(self, client: ChannelClient, msg: Body) -> None:
        pass

    def closed(self, client: ChannelClient) -> None:
        pass

    def changed(self) -> None:
        self._channels.broadcast(PAIRING_CHANNEL, self._notice(), role="owner")

    def _notice(self) -> Body:
        pending = [pending_out(r) for r in self._pairing.pending()]
        return PairingNotice(pending=pending).model_dump(mode="json")
