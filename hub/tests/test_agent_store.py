"""Where the agent keeps conversations, runs and remembered facts."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from shelter.agent import (
    MAX_FACTS,
    AgentRun,
    AgentStore,
    AssistantMessage,
    Conversation,
    Shown,
    Step,
    ToolCall,
    ToolMessage,
    UserMessage,
)
from shelter.db import Database


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
async def db(tmp_path: Path) -> AsyncIterator[Database]:
    db = await Database.open(tmp_path / "shelter.db")
    yield db
    await db.close()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def store(db: Database, clock: Clock) -> AgentStore:
    return AgentStore(db, clock)


def run(
    id: str, session: str, *, at: float, request: str = "dim the lights", client: str = "phone"
) -> AgentRun:
    call = ToolCall(id="c1", name="tapo_set_light", arguments='{"brightness":25}')
    return AgentRun(
        id=id,
        session=session,
        client=client,
        role="owner",
        model="m-1",
        started_at=at,
        duration=2.0,
        outcome="ok",
        request=request,
        reply="Dimmed.",
        messages=[
            UserMessage(content=request),
            AssistantMessage(tool_calls=(call,)),
            ToolMessage(tool_call_id="c1", content='{"ok":true}'),
            AssistantMessage(content="Dimmed."),
        ],
        steps=[
            Step(
                call="c1",
                operation="tapo.set_light",
                args={"brightness": 25},
                status="ok",
                result='{"ok":true}',
                duration=0.5,
            )
        ],
        shown=[Shown(entities=["tapo.desk"])],
        input_tokens=100,
        output_tokens=10,
    )


async def test_a_client_keeps_its_session_until_it_idles(store: AgentStore, clock: Clock) -> None:
    first = await store.current_session("phone", idle=60)
    clock.now += 30
    again = await store.current_session("phone", idle=60)
    other = await store.current_session("tv", idle=60)
    clock.now += 61
    later = await store.current_session("phone", idle=60)

    assert again == first
    assert other != first
    assert later not in (first, other)


async def test_a_saved_run_keeps_its_session_awake(store: AgentStore, clock: Clock) -> None:
    session = await store.current_session("phone", idle=60)
    clock.now += 50
    await store.save_run(run("r1", session, at=clock.now))
    clock.now += 50

    assert await store.current_session("phone", idle=60) == session


async def test_runs_come_back_as_saved(store: AgentStore, clock: Clock) -> None:
    session = await store.new_session("phone")
    saved = run("r1", session, at=1000.0)
    await store.save_run(saved)
    await store.save_run(run("r2", session, at=1010.0, request="play a movie"))

    assert await store.run("r1") == saved
    assert await store.run("nope") is None
    assert [r.id for r in await store.session_runs(session)] == ["r1", "r2"]
    assert [r.id for r in await store.runs(limit=10)] == ["r2", "r1"]
    assert [r.id for r in await store.runs(limit=1)] == ["r2"]
    assert await store.runs_since(1005.0) == 1


async def test_conversations_list_sessions_with_requests(store: AgentStore, clock: Clock) -> None:
    morning = await store.new_session("phone")
    await store.save_run(run("r1", morning, at=1000.0, request="lights on"))
    await store.save_run(run("r2", morning, at=1010.0, request="louder"))
    clock.now = 2000.0
    evening = await store.new_session("tv")
    await store.save_run(run("r3", evening, at=2000.0, request="play a movie", client="tv"))
    await store.new_session("phone")  # nothing asked in it

    assert await store.conversations(limit=10) == [
        Conversation(
            id=evening, client="tv", created_at=2000.0, last_at=2002.0, title="play a movie", runs=1
        ),
        Conversation(
            id=morning, client="phone", created_at=1000.0, last_at=1012.0, title="lights on", runs=2
        ),
    ]


async def test_deleting_a_conversation_forgets_its_runs(store: AgentStore) -> None:
    kept = await store.new_session("tv")
    gone = await store.new_session("phone")
    await store.save_run(run("r1", gone, at=1000.0))
    await store.save_run(run("r2", kept, at=1000.0))

    assert await store.delete_conversation(gone) is True
    assert await store.delete_conversation(gone) is False
    assert [r.id for r in await store.runs(limit=10)] == ["r2"]
    assert [c.id for c in await store.conversations(limit=10)] == [kept]


async def test_prune_drops_old_runs_and_sessions(store: AgentStore, clock: Clock) -> None:
    old = await store.new_session("phone")
    await store.save_run(run("r1", old, at=1000.0))
    clock.now = 5000.0
    new = await store.new_session("phone")
    await store.save_run(run("r2", new, at=5000.0))

    await store.prune(before=3000.0)

    assert [r.id for r in await store.runs(limit=10)] == ["r2"]
    assert [c.id for c in await store.conversations(limit=10)] == [new]
    assert await store.current_session("phone", idle=10_000) == new


async def test_prune_drops_a_session_without_runs(store: AgentStore, clock: Clock) -> None:
    old = await store.current_session("phone", idle=10_000)

    clock.now = 5000.0
    await store.prune(before=3000.0)

    assert await store.current_session("phone", idle=10_000) != old


async def test_facts_are_kept_in_order_and_forgotten(store: AgentStore) -> None:
    lamp = await store.add_fact("The desk lamp is 'the big light'", run="r1")
    volume = await store.add_fact("Usual TV volume is 12")
    assert lamp is not None and volume is not None

    assert [(f.text, f.run) for f in await store.facts()] == [
        ("The desk lamp is 'the big light'", "r1"),
        ("Usual TV volume is 12", None),
    ]
    assert await store.delete_fact(lamp.id) is True
    assert await store.delete_fact(lamp.id) is False
    assert [f.id for f in await store.facts()] == [volume.id]


async def test_the_list_of_facts_is_capped(store: AgentStore) -> None:
    for n in range(MAX_FACTS):
        assert await store.add_fact(f"fact {n}") is not None

    assert MAX_FACTS == 50
    assert await store.add_fact("one too many") is None
    assert len(await store.facts()) == MAX_FACTS
