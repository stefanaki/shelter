"""The `ping` channel: a client finds out whether its socket still works (§5.4)."""

from shelter.channels import Body, ChannelClient

PING_CHANNEL = "ping"


class PingChannel:
    """Answers every message with an empty one. A socket can look open after a phone sleeps
    or changes network while nothing gets through; browsers cannot send ping frames."""

    def opened(self, client: ChannelClient, hello: Body) -> None:
        client.send(PING_CHANNEL, {})

    def message(self, client: ChannelClient, msg: Body) -> None:
        client.send(PING_CHANNEL, {})

    def closed(self, client: ChannelClient) -> None:
        pass
