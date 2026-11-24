"""The outbox sends messages in order, each key's newest after the older messages it may
replace, and gives up on a client that lets too many pile up."""

from shelter.sessions import Outbox


def outbox(limit: int = 100) -> tuple[Outbox, list[None]]:
    full: list[None] = []
    return Outbox(limit=limit, full=lambda: full.append(None)), full


async def test_a_newer_state_follows_a_slice_queued_after_the_older_one() -> None:
    box, _ = outbox()
    box.put_latest(("state", "notes.diary"), "old")
    box.put_latest(("connection", "notes"), "slice")
    box.put_latest(("state", "notes.diary"), "new")
    box.put("result")

    assert await box.take() == ["slice", "new", "result"]


async def test_an_event_follows_the_slice_that_brings_its_entity() -> None:
    box, _ = outbox()
    box.put_latest(("connection", "notes"), "slice")
    box.put_latest(("state", "notes.todo"), "state")
    box.put("event")

    assert await box.take() == ["slice", "state", "event"]


async def test_messages_that_each_count_past_the_limit_are_dropped_and_tell_once() -> None:
    box, full = outbox(limit=2)
    for text in ("one", "two", "three", "four"):
        box.put(text)
    box.put_latest(("state", "notes.diary"), "state")

    assert full == [None]
    assert await box.take() == ["one", "two", "state"]


async def test_the_limit_counts_what_is_queued_now() -> None:
    box, full = outbox(limit=2)
    box.put("one")
    box.put("two")
    assert await box.take() == ["one", "two"]
    box.put("three")
    box.put("four")

    assert full == []
    assert await box.take() == ["three", "four"]
