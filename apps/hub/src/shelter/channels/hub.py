from shelter_core import Body, ChannelClient

from shelter.auth import Pairing
from shelter.channels.channels import Channels
from shelter.channels.pairing import PAIRING_CHANNEL, PairingChannel

PING_CHANNEL = "ping"


class PingChannel:
    """Answers every message with an empty one; browsers cannot send WebSocket ping frames."""

    def opened(self, client: ChannelClient, hello: Body) -> None:
        client.send(PING_CHANNEL, {})

    def message(self, client: ChannelClient, msg: Body) -> None:
        client.send(PING_CHANNEL, {})

    def closed(self, client: ChannelClient) -> None:
        pass


def add_hub_channels(channels: Channels, pairing: Pairing) -> None:
    channels.register(PING_CHANNEL, PingChannel())
    notices = PairingChannel(pairing)
    channels.register(PAIRING_CHANNEL, notices)
    pairing.on_change(notices.changed)
