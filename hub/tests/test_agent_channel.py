"""The `agent` channel and the agent's operations over a real socket (§5.4, §5.8)."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from live import NOTES, WAIT, Note, Running, call, receive_until, result, send_channel, serve
from pydantic import TypeAdapter
from scripted import Scripted, calls, say
from shelter.agent.wire import AgentNotice
from shelter.config import AgentSettings, Config
from shelter_core import Connection, EntityType, Plugin, Ref, Settings, action
from websockets.asyncio.client import ClientConnection

NOTICE: TypeAdapter[AgentNotice] = TypeAdapter(AgentNotice)


class Lock(EntityType):
    locked: bool


class NoSettings(Settings):
    pass


class Door(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("front", Lock, "Front door").set(Lock(locked=True))

    @action("Unlock a door.", confirm=True)
    async def unlock(self, lock: Ref[Lock]) -> None:
        self.entities[lock.local_id].set(Lock(locked=False))


DOOR = Plugin("door", "Door", Door, types=[Lock])


@dataclass
class Home:
    running: Running
    model: Scripted

    def value(self, entity: str) -> EntityType | None:
        state = self.running.hub.state.get(entity)
        return None if state is None else state.value


async def open_home(tmp_path: Path, config: Config | None = None) -> AsyncIterator[Home]:
    model = Scripted()
    async with serve(tmp_path, [NOTES, DOOR], config, llm=model) as running:
        await running.hub.connections.add("door", {})
        async with asyncio.timeout(WAIT):
            while (await running.hub.connections.get("door")).status != "running":  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        yield Home(running, model)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Home]:
    async for opened in open_home(tmp_path):
        yield opened


async def notices(ws: ClientConnection, until: str, **match: object) -> list[dict[str, Any]]:
    """The `agent` channel's messages up to the first `until` event that matches."""
    seen = await receive_until(ws, "channel", channel="agent", event=until, **match)
    found = [m for m in seen if m["type"] == "channel" and m["channel"] == "agent"]
    for notice in found:
        NOTICE.validate_python({k: v for k, v in notice.items() if k not in ("type", "channel")})
    return found


async def opened(
    home: Home, role: str = "owner", *, token: str | None = None
) -> tuple[ClientConnection, dict[str, Any]]:
    """A socket with the channel open, and the status it got. `token` reconnects a client."""
    ws = await home.running.connect(token or await home.running.token(role))
    await receive_until(ws, "sync")
    await send_channel(ws, "agent")
    return ws, (await notices(ws, "status"))[-1]


async def ask(ws: ClientConnection, text: str, request: str = "r1") -> None:
    await send_channel(ws, "agent", do="ask", text=text, request=request)


def unlocking() -> tuple[Any, ...]:
    return (
        calls(("load_tools", {"plugin": "door"})),
        calls(("door_unlock", {"lock": "door.front"})),
    )


async def test_an_owner_asks_and_gets_the_run_s_events_as_they_happen(home: Home) -> None:
    token = await home.running.token()
    ws, status = await opened(home, token=token)
    async with ws:
        assert status["available"] is True
        assert (status["model"], status["session"], status["runs"]) == ("scripted", None, [])
        home.model.add(
            calls(("load_tools", {"plugin": "notes"})),
            calls(("notes_write", {"note": "notes.shopping", "text": "eggs"})),
            say("Written."),
        )

        await ask(ws, "add eggs to the shopping list")
        events = await notices(ws, "done")

        assert [e["event"] for e in events] == [
            "started",
            "step",
            "step",
            "step",
            "step",
            "text",
            "done",
        ]
        assert (events[0]["request"], events[-1]["outcome"]) == ("r1", "ok")
        assert events[-1]["answer"] == "Written."
        assert home.value("notes.shopping") == Note(text="eggs")

    again, status = await opened(home, token=token)
    async with again:
        assert status["session"] == events[0]["session"]
        assert [r["request"] for r in status["runs"]] == ["add eggs to the shopping list"]
        assert [s["operation"] for s in status["runs"][0]["steps"]] == ["load_tools", "notes.write"]


async def test_an_owner_approves_a_step_that_asks_first(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(*unlocking(), say("Unlocked."))
        await ask(ws, "unlock the front door")
        confirm = (await notices(ws, "confirm"))[-1]
        assert (confirm["operation"], confirm["args"]) == ("door.unlock", {"lock": "door.front"})

        await send_channel(
            ws, "agent", do="decide", run=confirm["run"], call=confirm["call"], approve=True
        )
        done = (await notices(ws, "done"))[-1]

        assert done["outcome"] == "ok"
        assert home.value("door.front") == Lock(locked=False)


async def test_an_owner_cancels_a_run_and_asks_one_at_a_time(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(*unlocking())
        await ask(ws, "unlock the front door")
        confirm = (await notices(ws, "confirm"))[-1]

        await ask(ws, "and the back door", request="r2")
        refused = (await notices(ws, "done", request="r2"))[-1]
        assert (refused["run"], refused["outcome"]) == ("", "error")
        assert "still working" in refused["error"]

        await send_channel(ws, "agent", do="cancel", run=confirm["run"])
        done = (await notices(ws, "done", run=confirm["run"]))[-1]

        assert done["outcome"] == "cancelled"
        assert home.value("door.front") == Lock(locked=True)
        (saved,) = await result(ws, 1, "agent.runs")
        assert (saved["id"], saved["outcome"]) == (confirm["run"], "cancelled")


async def test_closing_the_socket_cancels_its_run(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(*unlocking())
        await ask(ws, "unlock the front door")
        await notices(ws, "confirm")

    store = home.running.hub.agent_store
    async with asyncio.timeout(WAIT):
        while not (runs := await store.runs(1)):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    assert runs[0].outcome == "cancelled"


async def test_a_new_conversation_leaves_the_last_one_behind(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(say("Hi."))
        await ask(ws, "hello")
        first = (await notices(ws, "started"))[-1]["session"]
        await notices(ws, "done")

        await send_channel(ws, "agent", do="new")
        status = (await notices(ws, "status"))[-1]

        assert status["session"] not in (None, first)
        assert status["runs"] == []


async def test_an_owner_reads_and_deletes_a_conversation(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(say("Hi."))
        await ask(ws, "hello")
        session = (await notices(ws, "done"))[0]["session"]

        (listed,) = await result(ws, 1, "agent.conversations")
        assert (listed["id"], listed["title"], listed["runs"]) == (session, "hello", 1)
        assert listed["client_name"] == "owner phone"
        detail = await result(ws, 2, "agent.conversation", id=session)
        assert [r["reply"] for r in detail["runs"]] == ["Hi."]

        assert await result(ws, 3, "agent.delete_conversation", id=session) is None

        assert await result(ws, 4, "agent.conversations") == []
        gone = (await call(ws, 5, "agent.conversation", id=session))[-1]
        assert gone["error"]["code"] == "not_found"


async def test_an_owner_reads_and_forgets_a_fact(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(calls(("remember", {"fact": "Likes tea."})), say("Noted."))
        await ask(ws, "remember that I like tea")
        await notices(ws, "done")

        (fact,) = await result(ws, 1, "agent.facts")
        assert fact["text"] == "Likes tea."

        assert await result(ws, 2, "agent.forget", id=fact["id"]) is None

        assert await result(ws, 3, "agent.facts") == []
        gone = (await call(ws, 4, "agent.forget", id=fact["id"]))[-1]
        assert gone["error"]["code"] == "not_found"


async def test_a_guest_is_refused_while_the_agent_is_for_owners(home: Home) -> None:
    ws, status = await opened(home, "guest")
    async with ws:
        assert status["available"] is False
        assert status["reason"]["code"] == "permission_denied"
        assert (status["model"], status["runs"]) == (None, [])

        await ask(ws, "hello")
        refused = (await notices(ws, "done"))[-1]

        assert (refused["run"], refused["request"], refused["outcome"]) == ("", "r1", "error")
        facts = (await call(ws, 1, "agent.facts"))[-1]
        assert facts["error"]["code"] == "permission_denied"


async def test_a_guest_asks_once_owners_let_guests_in(tmp_path: Path) -> None:
    config = Config(agent=AgentSettings(guests=True))
    async for home in open_home(tmp_path, config):
        ws, status = await opened(home, "guest")
        async with ws:
            assert (status["available"], status["model"]) == (True, None)
            home.model.add(say("Hi."))
            await ask(ws, "hello")
            assert (await notices(ws, "done"))[-1]["outcome"] == "ok"


async def test_a_bad_request_is_refused_with_its_problem(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        await send_channel(ws, "agent", do="ask", request="r9")
        refused = (await notices(ws, "done"))[-1]
        assert (refused["request"], refused["outcome"]) == ("r9", "error")
        assert "text" in refused["error"]


async def test_a_conversation_is_not_deleted_while_its_client_has_a_run(home: Home) -> None:
    ws, _ = await opened(home)
    async with ws:
        home.model.add(say("Hi."), *unlocking())
        await ask(ws, "hello")
        session = (await notices(ws, "done"))[0]["session"]
        await ask(ws, "unlock the front door", request="r2")
        confirm = (await notices(ws, "confirm"))[-1]

        busy = (await call(ws, 1, "agent.delete_conversation", id=session))[-1]
        assert busy["error"]["code"] == "unavailable"

        await send_channel(ws, "agent", do="cancel")
        await notices(ws, "done", run=confirm["run"])
        assert await result(ws, 2, "agent.delete_conversation", id=session) is None
        assert await result(ws, 3, "agent.runs") == []
