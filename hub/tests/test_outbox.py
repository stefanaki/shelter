"""The outbox sends each key's newest message, after the older messages it may replace."""

import json

from shelter.auth.clients import Client
from shelter.channels import SocketClient
from shelter.outbox import Outbox


async def test_a_newer_state_follows_a_slice_queued_after_the_older_one() -> None:
    outbox = Outbox()
    outbox.put_latest(("state", "notes.diary"), "old")
    outbox.put_latest(("connection", "notes"), "slice")
    outbox.put_latest(("state", "notes.diary"), "new")
    outbox.put("result")

    assert await outbox.take() == ["result", "slice", "new"]


async def test_a_channel_message_sent_as_latest_replaces_its_unsent_predecessor() -> None:
    outbox = Outbox()
    client = SocketClient(Client("c1", "phone", "owner", 0.0, None), outbox, None)
    client.send("spotify.spectrum", {"topic": "a", "n": 1}, latest="a")
    client.send("spotify.spectrum", {"topic": "b", "n": 1}, latest="b")
    client.send("spotify.spectrum", {"topic": "a", "n": 2}, latest="a")
    client.send("spotify.spectrum", {"n": 3})

    sent = [json.loads(text) for text in await outbox.take()]

    assert [(m.get("topic"), m["n"]) for m in sent] == [(None, 3), ("b", 1), ("a", 2)]


async def test_one_latest_key_on_two_channels_keeps_both() -> None:
    outbox = Outbox()
    client = SocketClient(Client("c1", "phone", "owner", 0.0, None), outbox, None)
    client.send("one", {"n": 1}, latest="k")
    client.send("two", {"n": 2}, latest="k")

    assert len(await outbox.take()) == 2
