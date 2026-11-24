from collections.abc import Mapping

from core_doubles import Host
from pydantic import JsonValue
from shelter_core import Body, Connection, Role, Settings, Topics


class Client:
    """A client's socket: what it would receive."""

    def __init__(self, name: str, role: Role = "owner") -> None:
        self.id = name
        self.name = name
        self.role: Role = role
        self.address = None
        self.got: list[tuple[str, Body, str | None]] = []

    def send(
        self, channel: str, msg: Mapping[str, JsonValue], *, latest: str | None = None
    ) -> None:
        self.got.append((channel, dict(msg), latest))

    async def request(
        self,
        channel: str,
        msg: Mapping[str, JsonValue],
        *,
        timeout: float,  # noqa: ASYNC109
    ) -> Body:
        raise NotImplementedError


class Changes:
    def __init__(self) -> None:
        self.seen: list[tuple[str, bool]] = []

    def __call__(self, topic: str, watched: bool) -> None:
        self.seen.append((topic, watched))


class Spotify(Connection[Settings]):
    async def start(self) -> None: ...


def spectrum(changes: Changes) -> Topics:
    return Topics(Spotify(Host(Settings(), id="spotify")), "spectrum", changes)


def watch(topic: str) -> Body:
    return {"do": "watch", "topic": topic}


def unwatch(topic: str) -> Body:
    return {"do": "unwatch", "topic": topic}


def test_it_registers_its_channel() -> None:
    host = Host(Settings(), id="spotify")
    topics = Topics(Spotify(host), "spectrum", Changes())

    assert topics.channel == "spotify.spectrum"
    assert host.channels == {"spectrum": topics}


def test_a_topic_is_watched_from_its_first_watcher_to_its_last() -> None:
    changes = Changes()
    topics = spectrum(changes)
    phone, tv = Client("phone"), Client("tv")

    topics.opened(phone, watch("spotify.pc"))
    topics.message(tv, watch("spotify.pc"))
    topics.message(phone, unwatch("spotify.pc"))
    assert topics.watched() == {"spotify.pc"}
    topics.message(tv, unwatch("spotify.pc"))

    assert changes.seen == [("spotify.pc", True), ("spotify.pc", False)]
    assert topics.watched() == frozenset()


def test_a_closed_socket_stops_watching_its_topics() -> None:
    changes = Changes()
    topics = spectrum(changes)
    phone = Client("phone")
    topics.opened(phone, watch("spotify.pc"))
    topics.message(phone, watch("spotify.desk"))

    topics.closed(phone)

    assert sorted(changes.seen) == [
        ("spotify.desk", False),
        ("spotify.desk", True),
        ("spotify.pc", False),
        ("spotify.pc", True),
    ]


def test_watching_twice_counts_once() -> None:
    changes = Changes()
    topics = spectrum(changes)
    phone = Client("phone")
    topics.opened(phone, watch("spotify.pc"))
    topics.message(phone, watch("spotify.pc"))

    topics.message(phone, unwatch("spotify.pc"))

    assert changes.seen == [("spotify.pc", True), ("spotify.pc", False)]


def test_a_publish_reaches_the_topic_s_watchers_as_the_latest_frame() -> None:
    topics = spectrum(Changes())
    phone, tv, other = Client("phone"), Client("tv"), Client("other")
    topics.opened(phone, watch("spotify.pc"))
    topics.opened(tv, watch("spotify.pc"))
    topics.opened(other, watch("spotify.desk"))

    topics.publish("spotify.pc", {"bands": [1, 2]})

    sent = ("spotify.spectrum", {"topic": "spotify.pc", "bands": [1, 2]}, "spotify.pc")
    assert phone.got == [sent]
    assert tv.got == [sent]
    assert other.got == []


def test_a_topic_the_client_may_not_watch_is_ignored() -> None:
    changes = Changes()
    topics = Topics(
        Spotify(Host(Settings(), id="spotify")),
        "spectrum",
        changes,
        allowed=lambda client, topic: client.role == "owner",
    )
    guest = Client("guest", "guest")

    topics.opened(guest, watch("spotify.pc"))
    topics.publish("spotify.pc", {"bands": []})

    assert changes.seen == []
    assert guest.got == []


def test_a_message_that_is_not_a_watch_is_ignored() -> None:
    changes = Changes()
    topics = spectrum(changes)
    phone = Client("phone")

    topics.opened(phone, {})
    topics.message(phone, {"do": "watch", "topic": 3})
    topics.message(phone, {"do": "dance", "topic": "spotify.pc"})
    topics.message(phone, unwatch("spotify.pc"))

    assert changes.seen == []
