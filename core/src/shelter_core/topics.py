"""Topics: a channel whose clients watch named streams, such as a player's spectrum (§4.5).

A client sends `{do: "watch", topic}` and `{do: "unwatch", topic}`; its socket closing
unwatches everything. The plugin hears when a topic gains its first watcher and loses its
last, so it produces a stream only while someone looks at it.
"""

from collections.abc import Callable, Mapping

from pydantic import JsonValue

from shelter_core.channels import Body, ChannelClient
from shelter_core.connection import Connection
from shelter_core.settings import Settings

type TopicChanged = Callable[[str, bool], None]
type TopicAllowed = Callable[[ChannelClient, str], bool]


def _anyone(client: ChannelClient, topic: str) -> bool:
    return True


class Topics:
    """A channel handler that tracks who watches which topic. It handles the connection's
    channel `name`. `changed(topic, watched)` is called on the event loop and must be cheap;
    `allowed` refuses a client a topic."""

    def __init__(
        self,
        connection: Connection[Settings],
        name: str,
        changed: TopicChanged,
        *,
        allowed: TopicAllowed = _anyone,
    ) -> None:
        self._changed = changed
        self._allowed = allowed
        self._watchers: dict[str, set[ChannelClient]] = {}
        self.channel: str = connection.channel(name, self)

    def watched(self) -> frozenset[str]:
        return frozenset(self._watchers)

    def publish(self, topic: str, msg: Mapping[str, JsonValue]) -> None:
        """Send `msg` with its topic to the topic's watchers. A watcher that has not
        received the topic's last message gets this one in its place."""
        body = {**msg, "topic": topic}
        for client in self._watchers.get(topic, ()):
            client.send(self.channel, body, latest=topic)

    def opened(self, client: ChannelClient, hello: Body) -> None:
        self.message(client, hello)

    def message(self, client: ChannelClient, msg: Body) -> None:
        topic = msg.get("topic")
        if not isinstance(topic, str):
            return
        match msg.get("do"):
            case "watch" if self._allowed(client, topic):
                self._watch(client, topic)
            case "unwatch":
                self._unwatch(client, topic)
            case _:
                pass

    def closed(self, client: ChannelClient) -> None:
        for topic in [t for t, clients in self._watchers.items() if client in clients]:
            self._unwatch(client, topic)

    def _watch(self, client: ChannelClient, topic: str) -> None:
        first = topic not in self._watchers
        self._watchers.setdefault(topic, set()).add(client)
        if first:
            self._changed(topic, True)

    def _unwatch(self, client: ChannelClient, topic: str) -> None:
        clients = self._watchers.get(topic)
        if clients is None or client not in clients:
            return
        clients.discard(client)
        if not clients:
            del self._watchers[topic]
            self._changed(topic, False)
