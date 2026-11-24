"""The store: key-value pairs and collections.

The tests named `test_<v2 store>_<method>_…` run each query of v2's `automation/store.py`,
`agent/store.py` and `notify/store.py` on collections, as the plugins that port them will."""

import hashlib
import logging
from collections.abc import AsyncIterator, Sequence
from pathlib import Path
from typing import Protocol

import pytest
from pydantic import BaseModel
from shelter.db import Database, Stores
from shelter_core import Store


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
def store(db: Database, clock: Clock) -> Store:
    return Stores(db, clock).store("home")


class Note(BaseModel):
    text: str


class Run(BaseModel):
    id: str
    automation: str
    started_at: float
    outcome: str = "ok"


class Automation(BaseModel):
    id: str
    name: str
    last_run: Run | None = None


class Session(BaseModel):
    id: str
    client: str
    created_at: float
    last_at: float


class Conversation(BaseModel):
    """A session once it has a run."""

    id: str
    client: str
    title: str
    runs: int
    last_at: float


class AgentRun(BaseModel):
    id: str
    session: str
    client: str
    started_at: float
    duration: float = 1.0
    request: str = ""


class Fact(BaseModel):
    id: str
    text: str


class Subscription(BaseModel):
    id: str
    client: str
    endpoint: str
    p256dh: str
    auth: str


class HasId(Protocol):
    @property
    def id(self) -> str: ...


def ids(records: Sequence[HasId]) -> list[str]:
    return [record.id for record in records]


# -- key-value ------------------------------------------------------------------------------


async def test_a_key_keeps_its_value_by_connection(db: Database, clock: Clock) -> None:
    home, cabin = Stores(db, clock).store("home"), Stores(db, clock).store("cabin")
    await home.set("token", {"access": "a"})
    await home.set("token", {"access": "b"})
    await cabin.set("token", "c")
    await home.set("gone", 1)
    await home.delete("gone")
    await home.delete("never")

    assert await home.get("token") == {"access": "b"}
    assert await cabin.get("token") == "c"
    assert await home.get("gone") is None


# -- collections ----------------------------------------------------------------------------


async def test_a_record_is_kept_by_connection_and_collection(db: Database, clock: Clock) -> None:
    home, cabin = Stores(db, clock).store("home"), Stores(db, clock).store("cabin")
    await home.collection("notes", Note).put("a", Note(text="home"))
    await home.collection("todo", Note).put("a", Note(text="todo"))
    await cabin.collection("notes", Note).put("a", Note(text="cabin"))

    assert await home.collection("notes", Note).get("a") == Note(text="home")
    assert await home.collection("todo", Note).get("a") == Note(text="todo")
    assert await cabin.collection("notes", Note).get("a") == Note(text="cabin")
    assert await home.collection("notes", Note).get("b") is None


async def test_replacing_a_record_keeps_its_time_unless_given(store: Store, clock: Clock) -> None:
    notes = store.collection("notes", Note)
    await notes.put("a", Note(text="first"), group="x")
    clock.now += 10
    await notes.put("b", Note(text="second"))
    clock.now += 10
    await notes.put("a", Note(text="first, changed"), group="y")

    assert await notes.list() == [Note(text="first, changed"), Note(text="second")]
    assert await notes.list(group="y") == [Note(text="first, changed")]
    assert await notes.count(group="x") == 0

    await notes.put("a", Note(text="first, moved"), at=clock.now)

    assert await notes.list() == [Note(text="second"), Note(text="first, moved")]


async def test_records_at_one_time_keep_the_order_they_were_added_in(store: Store) -> None:
    notes = store.collection("notes", Note)
    for name in ("c", "a", "b"):
        await notes.put(name, Note(text=name), at=5.0)

    assert [n.text for n in await notes.list()] == ["c", "a", "b"]
    assert [n.text for n in await notes.list(newest_first=True)] == ["b", "a", "c"]


async def test_since_and_before_bound_the_time(store: Store) -> None:
    notes = store.collection("notes", Note)
    for at in (1.0, 2.0, 3.0, 4.0):
        await notes.put(str(at), Note(text=str(at)), at=at)

    assert [n.text for n in await notes.list(since=2.0, before=4.0)] == ["2.0", "3.0"]
    assert await notes.count(since=2.0) == 3
    assert await notes.count(before=2.0) == 1
    assert await notes.count() == 4


async def test_delete_matches_every_given_argument(store: Store) -> None:
    notes = store.collection("notes", Note)
    for name, group, at in (("a", "x", 1.0), ("b", "x", 2.0), ("c", "y", 1.0), ("d", None, 3.0)):
        await notes.put(name, Note(text=name), group=group, at=at)

    assert await notes.delete("a", group="y") == 0
    assert await notes.delete(group="x", since=2.0) == 1
    assert await notes.delete("a") == 1
    assert [n.text for n in await notes.list()] == ["c", "d"]
    assert await notes.delete() == 2


async def test_a_record_that_no_longer_validates_is_skipped_and_logged(
    store: Store, caplog: pytest.LogCaptureFixture
) -> None:
    await store.collection("notes", Note).put("old", Note(text="old"), at=1.0)
    await store.collection("notes", Fact).put("new", Fact(id="new", text="new"), at=2.0)

    with caplog.at_level(logging.WARNING):
        facts = await store.collection("notes", Fact).list()
        old = await store.collection("notes", Fact).get("old")

    assert facts == [Fact(id="new", text="new")]
    assert old is None
    assert "home" in caplog.text
    assert "notes" in caplog.text
    assert "old" in caplog.text


# -- v2's automation/store.py ---------------------------------------------------------------


async def record_run(store: Store, automation: Automation, run: Run) -> None:
    """Keep a run, and the automation's last run on the automation."""
    await store.collection("runs", Run).put(run.id, run, group=automation.id, at=run.started_at)
    await store.collection("automations", Automation).put(
        automation.id, automation.model_copy(update={"last_run": run})
    )


async def test_automation_store_automations_lists_every_automation_oldest_first(
    store: Store, clock: Clock
) -> None:
    automations = store.collection("automations", Automation)
    await automations.put("night", Automation(id="night", name="Night"))
    clock.now += 1
    await automations.put("away", Automation(id="away", name="Away"))

    assert ids(await automations.list()) == ["night", "away"]


async def test_automation_store_put_replaces_an_automation_and_keeps_its_place(
    store: Store, clock: Clock
) -> None:
    automations = store.collection("automations", Automation)
    await automations.put("night", Automation(id="night", name="Night"))
    clock.now += 1
    await automations.put("away", Automation(id="away", name="Away"))
    clock.now += 1
    await automations.put("night", Automation(id="night", name="Late night"))

    assert [a.name for a in await automations.list()] == ["Late night", "Away"]


async def test_automation_store_delete_forgets_an_automation_and_its_runs(store: Store) -> None:
    night, away = Automation(id="night", name="Night"), Automation(id="away", name="Away")
    await record_run(store, night, Run(id="r1", automation="night", started_at=1.0))
    await record_run(store, away, Run(id="r2", automation="away", started_at=2.0))

    await store.collection("automations", Automation).delete("night")
    await store.collection("runs", Run).delete(group="night")

    assert ids(await store.collection("automations", Automation).list()) == ["away"]
    assert ids(await store.collection("runs", Run).list()) == ["r2"]


async def test_automation_store_add_run_keeps_the_run_under_its_automation(store: Store) -> None:
    night = Automation(id="night", name="Night")
    await record_run(store, night, Run(id="r1", automation="night", started_at=1.0))

    assert await store.collection("runs", Run).get("r1") == Run(
        id="r1", automation="night", started_at=1.0
    )
    assert await store.collection("runs", Run).count(group="night") == 1


async def test_automation_store_last_runs_is_a_field_on_each_automation(store: Store) -> None:
    night, away = Automation(id="night", name="Night"), Automation(id="away", name="Away")
    await store.collection("automations", Automation).put("away", away)
    await record_run(store, night, Run(id="r1", automation="night", started_at=1.0))
    await record_run(store, night, Run(id="r2", automation="night", started_at=2.0))

    last_runs = {
        a.id: a.last_run.id
        for a in await store.collection("automations", Automation).list()
        if a.last_run is not None
    }

    assert last_runs == {"night": "r2"}


async def test_automation_store_drop_runs_forgets_runs_started_before_a_time(
    store: Store,
) -> None:
    night = Automation(id="night", name="Night")
    for index, started in enumerate((1.0, 2.0, 3.0)):
        await record_run(store, night, Run(id=f"r{index}", automation="night", started_at=started))

    await store.collection("runs", Run).delete(before=2.0)

    assert ids(await store.collection("runs", Run).list()) == ["r1", "r2"]


async def test_automation_store_runs_lists_an_automations_latest_runs_newest_first(
    store: Store,
) -> None:
    night, away = Automation(id="night", name="Night"), Automation(id="away", name="Away")
    for index, started in enumerate((1.0, 2.0, 3.0)):
        await record_run(store, night, Run(id=f"n{index}", automation="night", started_at=started))
    await record_run(store, away, Run(id="a0", automation="away", started_at=4.0))

    runs = await store.collection("runs", Run).list(group="night", newest_first=True, limit=2)

    assert ids(runs) == ["n2", "n1"]


# -- v2's agent/store.py --------------------------------------------------------------------


IDLE = 30 * 60.0


async def recent_session(store: Store, client: str, now: float) -> Session | None:
    sessions = store.collection("sessions", Session)
    latest = await sessions.list(group=client, newest_first=True, limit=1)
    if latest and now - latest[0].last_at < IDLE:
        return latest[0]
    return None


async def new_session(store: Store, id: str, client: str, now: float) -> Session:
    session = Session(id=id, client=client, created_at=now, last_at=now)
    await store.collection("sessions", Session).put(id, session, group=client, at=now)
    return session


async def save_run(store: Store, run: AgentRun) -> None:
    """Keep the run; the session's conversation counts it, and both move on in time."""
    ended = run.started_at + run.duration
    await store.collection("agent_runs", AgentRun).put(
        run.id, run, group=run.session, at=run.started_at
    )
    conversations = store.collection("conversations", Conversation)
    known = await conversations.get(run.session)
    if known is None:
        conversation = Conversation(
            id=run.session, client=run.client, title=run.request, runs=1, last_at=ended
        )
    else:
        last_at = max(known.last_at, ended)
        conversation = known.model_copy(update={"runs": known.runs + 1, "last_at": last_at})
    await conversations.put(run.session, conversation, at=conversation.last_at)
    sessions = store.collection("sessions", Session)
    session = await sessions.get(run.session)
    if session is not None:
        moved = session.model_copy(update={"last_at": conversation.last_at})
        await sessions.put(session.id, moved, group=session.client, at=moved.last_at)


async def test_agent_store_recent_session_is_the_clients_latest_while_not_idle(
    store: Store,
) -> None:
    await new_session(store, "s1", "phone", now=0.0)
    await save_run(store, AgentRun(id="r1", session="s1", client="phone", started_at=10.0))

    assert await recent_session(store, "phone", now=100.0) == Session(
        id="s1", client="phone", created_at=0.0, last_at=11.0
    )
    assert await recent_session(store, "phone", now=11.0 + IDLE) is None
    assert await recent_session(store, "tv", now=100.0) is None


async def test_agent_store_new_session_becomes_the_clients_current_session(store: Store) -> None:
    await new_session(store, "s1", "phone", now=0.0)
    await save_run(store, AgentRun(id="r1", session="s1", client="phone", started_at=10.0))
    await new_session(store, "s2", "phone", now=20.0)

    current = await recent_session(store, "phone", now=30.0)

    assert current is not None
    assert current.id == "s2"


async def test_agent_store_save_run_keeps_the_run_and_moves_its_session_on(
    store: Store,
) -> None:
    await new_session(store, "s1", "phone", now=0.0)
    await save_run(
        store, AgentRun(id="r1", session="s1", client="phone", started_at=10.0, duration=5.0)
    )

    assert await store.collection("agent_runs", AgentRun).count(group="s1") == 1
    session = await store.collection("sessions", Session).get("s1")
    assert session is not None
    assert session.last_at == 15.0


async def test_agent_store_conversations_lists_sessions_with_runs_latest_first(
    store: Store,
) -> None:
    await new_session(store, "s1", "phone", now=0.0)
    await new_session(store, "s2", "tv", now=1.0)
    await new_session(store, "s3", "phone", now=50.0)
    await save_run(
        store, AgentRun(id="a", session="s1", client="phone", started_at=2.0, request="lights")
    )
    await save_run(
        store, AgentRun(id="b", session="s2", client="tv", started_at=3.0, request="play")
    )
    await save_run(
        store, AgentRun(id="c", session="s1", client="phone", started_at=4.0, request="off")
    )

    conversations = await store.collection("conversations", Conversation).list(
        newest_first=True, limit=10
    )

    assert [(c.id, c.title, c.runs) for c in conversations] == [
        ("s1", "lights", 2),
        ("s2", "play", 1),
    ]


async def test_agent_store_conversation_gets_one_session_with_runs(store: Store) -> None:
    await new_session(store, "s1", "phone", now=0.0)
    await new_session(store, "s2", "phone", now=1.0)
    await save_run(store, AgentRun(id="a", session="s1", client="phone", started_at=2.0))

    conversations = store.collection("conversations", Conversation)

    assert (await conversations.get("s1")) is not None
    assert await conversations.get("s2") is None


async def test_agent_store_delete_conversation_forgets_the_session_and_its_runs(
    store: Store,
) -> None:
    for session in ("s1", "s2"):
        await new_session(store, session, "phone", now=0.0)
        await save_run(
            store, AgentRun(id=f"{session}-r", session=session, client="phone", started_at=1.0)
        )

    deleted = await store.collection("conversations", Conversation).delete("s1")
    await store.collection("sessions", Session).delete("s1")
    await store.collection("agent_runs", AgentRun).delete(group="s1")
    again = await store.collection("conversations", Conversation).delete("s1")

    assert (deleted, again) == (1, 0)
    assert ids(await store.collection("sessions", Session).list()) == ["s2"]
    assert ids(await store.collection("agent_runs", AgentRun).list()) == ["s2-r"]


async def test_agent_store_run_gets_one_run(store: Store) -> None:
    run = AgentRun(id="r1", session="s1", client="phone", started_at=1.0, request="hi")
    await save_run(store, run)

    assert await store.collection("agent_runs", AgentRun).get("r1") == run
    assert await store.collection("agent_runs", AgentRun).get("r2") is None


async def test_agent_store_session_runs_lists_a_sessions_runs_oldest_first(store: Store) -> None:
    for id, session, started in (("b", "s1", 2.0), ("a", "s1", 1.0), ("c", "s2", 0.5)):
        await save_run(store, AgentRun(id=id, session=session, client="phone", started_at=started))

    assert ids(await store.collection("agent_runs", AgentRun).list(group="s1")) == ["a", "b"]


async def test_agent_store_runs_lists_the_latest_runs_newest_first(store: Store) -> None:
    for id, session, started in (("a", "s1", 1.0), ("b", "s2", 2.0), ("c", "s1", 3.0)):
        await save_run(store, AgentRun(id=id, session=session, client="phone", started_at=started))

    runs = await store.collection("agent_runs", AgentRun).list(newest_first=True, limit=2)

    assert ids(runs) == ["c", "b"]


async def test_agent_store_runs_since_counts_the_runs_since_a_time(store: Store) -> None:
    for id, started in (("a", 1.0), ("b", 2.0), ("c", 3.0)):
        await save_run(store, AgentRun(id=id, session="s1", client="phone", started_at=started))

    assert await store.collection("agent_runs", AgentRun).count(since=2.0) == 2


async def test_agent_store_prune_forgets_runs_and_sessions_before_a_time(store: Store) -> None:
    await new_session(store, "old", "phone", now=0.0)
    await save_run(store, AgentRun(id="a", session="old", client="phone", started_at=1.0))
    await new_session(store, "new", "phone", now=5.0)
    await save_run(store, AgentRun(id="b", session="new", client="phone", started_at=10.0))
    cutoff = 8.0

    await store.collection("agent_runs", AgentRun).delete(before=cutoff)
    await store.collection("sessions", Session).delete(before=cutoff)
    await store.collection("conversations", Conversation).delete(before=cutoff)

    assert ids(await store.collection("agent_runs", AgentRun).list()) == ["b"]
    assert ids(await store.collection("sessions", Session).list()) == ["new"]
    assert ids(await store.collection("conversations", Conversation).list()) == ["new"]


MAX_FACTS = 3


async def add_fact(store: Store, fact: Fact) -> bool:
    facts = store.collection("facts", Fact)
    if await facts.count() >= MAX_FACTS:
        return False
    await facts.put(fact.id, fact)
    return True


async def test_agent_store_facts_lists_facts_in_the_order_they_were_added(
    store: Store, clock: Clock
) -> None:
    for id in ("f2", "f1", "f3"):
        await add_fact(store, Fact(id=id, text=id))
        clock.now += 1

    assert ids(await store.collection("facts", Fact).list()) == ["f2", "f1", "f3"]


async def test_agent_store_add_fact_refuses_a_fact_when_the_list_is_full(store: Store) -> None:
    added = [await add_fact(store, Fact(id=str(n), text=str(n))) for n in range(MAX_FACTS + 1)]

    assert added == [True, True, True, False]
    assert await store.collection("facts", Fact).count() == MAX_FACTS


async def test_agent_store_delete_fact_says_whether_it_was_there(store: Store) -> None:
    await add_fact(store, Fact(id="f1", text="The cat is Rex"))
    facts = store.collection("facts", Fact)

    assert (await facts.delete("f1"), await facts.delete("f1")) == (1, 0)


# -- v2's notify/store.py -------------------------------------------------------------------


async def subscribe(store: Store, client: str, endpoint: str, key: str = "k") -> str:
    id = hashlib.sha256(endpoint.encode()).hexdigest()
    subscription = Subscription(id=id, client=client, endpoint=endpoint, p256dh=key, auth="a")
    await store.collection("subscriptions", Subscription).put(id, subscription, group=client)
    return id


async def test_notify_store_put_moves_a_known_endpoint_to_its_new_client(
    store: Store, clock: Clock
) -> None:
    await subscribe(store, "phone", "https://push/1")
    clock.now += 1
    await subscribe(store, "phone", "https://push/2")
    clock.now += 1
    await subscribe(store, "tablet", "https://push/1", key="new")

    subscriptions = await store.collection("subscriptions", Subscription).list()

    assert [(s.client, s.endpoint, s.p256dh) for s in subscriptions] == [
        ("tablet", "https://push/1", "new"),
        ("phone", "https://push/2", "k"),
    ]


async def test_notify_store_remove_forgets_one_clients_endpoint(store: Store) -> None:
    id = await subscribe(store, "phone", "https://push/1")
    subscriptions = store.collection("subscriptions", Subscription)

    assert await subscriptions.delete(id, group="tablet") == 0
    assert await subscriptions.delete(id, group="phone") == 1
    assert await subscriptions.count() == 0


async def test_notify_store_forget_unpaired_forgets_the_subscriptions_of_unpaired_clients(
    store: Store,
) -> None:
    await subscribe(store, "phone", "https://push/1")
    await subscribe(store, "old", "https://push/2")
    await subscribe(store, "old", "https://push/3")
    paired = {"phone", "tv"}
    subscriptions = store.collection("subscriptions", Subscription)

    unpaired = sorted({s.client for s in await subscriptions.list()} - paired)
    for client in unpaired:
        await subscriptions.delete(group=client)

    assert unpaired == ["old"]
    assert [s.client for s in await subscriptions.list()] == ["phone"]


async def test_notify_store_subscriptions_lists_every_or_one_clients_oldest_first(
    store: Store, clock: Clock
) -> None:
    for client, endpoint in (
        ("tv", "https://push/1"),
        ("phone", "https://push/2"),
        ("tv", "https://push/3"),
    ):
        await subscribe(store, client, endpoint)
        clock.now += 1
    subscriptions = store.collection("subscriptions", Subscription)

    assert [s.endpoint for s in await subscriptions.list()] == [
        "https://push/1",
        "https://push/2",
        "https://push/3",
    ]
    assert [s.endpoint for s in await subscriptions.list(group="tv")] == [
        "https://push/1",
        "https://push/3",
    ]


async def test_notify_store_forget_gone_forgets_subscriptions_by_id(store: Store) -> None:
    gone = await subscribe(store, "phone", "https://push/1")
    await subscribe(store, "phone", "https://push/2")
    subscriptions = store.collection("subscriptions", Subscription)

    await subscriptions.delete(gone)

    assert [s.endpoint for s in await subscriptions.list()] == ["https://push/2"]
