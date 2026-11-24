"""The outbox sends each key's newest message, after the older messages it may replace."""

from shelter.sessions import Outbox


async def test_a_newer_state_follows_a_slice_queued_after_the_older_one() -> None:
    outbox = Outbox()
    outbox.put_latest(("state", "notes.diary"), "old")
    outbox.put_latest(("connection", "notes"), "slice")
    outbox.put_latest(("state", "notes.diary"), "new")
    outbox.put("result")

    assert await outbox.take() == ["result", "slice", "new"]
