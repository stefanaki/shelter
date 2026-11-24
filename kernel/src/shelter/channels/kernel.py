"""The kernel's own channels (§5.4)."""

from shelter.auth import Pairing
from shelter.channels.channels import Channels
from shelter.channels.pairing import PAIRING_CHANNEL, PairingChannel
from shelter.channels.ping import PING_CHANNEL, PingChannel


def add_kernel_channels(channels: Channels, pairing: Pairing) -> None:
    """Serve `ping` and `pairing` for the hub's life."""
    channels.register(PING_CHANNEL, PingChannel())
    notices = PairingChannel(pairing)
    channels.register(PAIRING_CHANNEL, notices)
    pairing.on_change(notices.changed)
