"""The `agent.chat` channel and the history operations over a real socket (§4.5, §7.1)."""

import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from agent_home import HOME, Home, LightState, scripted
from live import NOTES, WAIT, Running, call, receive_until, send_channel, serve
from pydantic import JsonValue
from scripted_model import Scripted, calls, say
from shelter_agent import PLUGIN
from shelter_agent.connection import Assistant
from shelter_agent.wire import AgentMessage
from shelter_core import Role, State
from websockets.asyncio.client import ClientConnection

CHAT = "agent.chat"


@dataclass(frozen=True, slots=True)
class Hub:
    running: Running
    model: Scripted

    def value(self, entity: str) -> State | None:
        state = self.running.kernel.registry.state(entity)
        return None if state is None else state.value

    @property
    def assistant(self) -> Assistant:
        return self.running.kernel.running("agent", Assistant)


@asynccontextmanager
async def open_hub(tmp_path: Path, **settings: JsonValue) -> AsyncGenerator[Hub]:
    model = Scripted()
    async with serve(tmp_path, [NOTES, HOME, scripted(model)]) as running:
        kernel = running.kernel
        await kernel.supervisor.add("home", {})
        await kernel.supervisor.add("agent", settings)
        for connection in ("home", "agent"):
            await kernel.until_status(connection, "running")
        yield Hub(running, model)


@pytest.fixture
async def hub(tmp_path: Path) -> AsyncIterator[Hub]:
    async with open_hub(tmp_path) as opened:
        yield opened


async def notices(ws: ClientConnection, until: str, **match: object) -> list[dict[str, Any]]:
    """The channel's messages up to the first `until` event that matches."""
    seen = await receive_until(ws, "channel", channel=CHAT, event=until, **match)
    found = [m for m in seen if m["type"] == "channel" and m["channel"] == CHAT]
    for notice in found:
        AgentMessage.model_validate(
            {k: v for k, v in notice.items() if k not in ("type", "channel", "id")}
        )
    return found


async def opened(
    hub: Hub, role: Role = "owner", *, token: str | None = None
) -> tuple[ClientConnection, dict[str, Any]]:
    """A socket with the channel open, and the status it got. `token` reconnects a client."""
    ws = await hub.running.connect(token or await hub.running.token(role))
    await receive_until(ws, "sync")
    await send_channel(ws, CHAT)
    return ws, (await notices(ws, "status"))[-1]


async def ask(ws: ClientConnection, text: str, request: str = "r1") -> None:
    await send_channel(ws, CHAT, do="ask", text=text, request=request)


async def answer(ws: ClientConnection, confirm: dict[str, Any], *, approve: bool) -> None:
    await send_channel(ws, CHAT, reply=confirm["id"], approve=approve)


async def result(ws: ClientConnection, call_id: int, op: str, **args: object) -> Any:
    answered = (await call(ws, call_id, "agent", op, **args))[-1]
    assert "error" not in answered or answered["error"] is None, answered
    return answered["result"]


def rebooting() -> tuple[Any, ...]:
    return (calls(("home_reboot", {"target": "home", "light": "home.living"})),)


async def test_an_owner_asks_and_gets_the_run_s_events_as_they_happen(hub: Hub) -> None:
    token = await hub.running.token()
    ws, status = await opened(hub, token=token)
    async with ws:
        assert status["available"] is True
        assert (status["model"], status["session"], status["runs"]) == ("scripted", None, [])
        hub.model.add(
            calls(("home_light_set", {"target": "home.living", "brightness": 25})),
            say("Dimmed."),
        )

        await ask(ws, "dim the living room")
        events = await notices(ws, "done")

        assert [e["event"] for e in events] == ["started", "step", "step", "text", "done"]
        assert (events[0]["request"], events[-1]["outcome"]) == ("r1", "ok")
        assert events[-1]["answer"] == "Dimmed."
        assert hub.value("home.living") == LightState(on=True, brightness=25)

    again, status = await opened(hub, token=token)
    async with again:
        assert status["session"] == events[0]["session"]
        assert [r["request"] for r in status["runs"]] == ["dim the living room"]
        assert [(s["target"], s["op"]) for s in status["runs"][0]["steps"]] == [
            ("home.living", "home.light.set")
        ]


async def test_an_owner_approves_a_step_that_asks_first(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(*rebooting(), say("Rebooted."))
        await ask(ws, "reboot the living room light")
        confirm = (await notices(ws, "confirm"))[-1]
        assert (confirm["target"], confirm["op"], confirm["args"]) == (
            "home",
            "home.reboot",
            {"light": "home.living"},
        )
        assert hub.running.kernel.running("home", Home).reboots == 0

        await answer(ws, confirm, approve=True)
        done = (await notices(ws, "done"))[-1]

        assert done["outcome"] == "ok"
        assert hub.running.kernel.running("home", Home).reboots == 1


async def test_an_owner_declines_a_step_that_asks_first(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(*rebooting(), say("Left alone."))
        await ask(ws, "reboot the living room light")
        asked = await notices(ws, "confirm")
        session, confirm = asked[0]["session"], asked[-1]

        await answer(ws, confirm, approve=False)
        done = (await notices(ws, "done"))[-1]

        assert done["outcome"] == "ok"
        assert hub.running.kernel.running("home", Home).reboots == 0
        (saved,) = (await result(ws, 1, "agent.conversation", id=session))["runs"]
        assert [s["status"] for s in saved["steps"]] == ["denied"]


async def test_an_owner_cancels_a_run_and_asks_one_at_a_time(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(*rebooting())
        await ask(ws, "reboot the living room light")
        asked = await notices(ws, "confirm")
        session, confirm = asked[0]["session"], asked[-1]

        await ask(ws, "and the bedroom", request="r2")
        refused = (await notices(ws, "done", request="r2"))[-1]
        assert (refused["run"], refused["outcome"]) == ("", "error")
        assert "still working" in refused["error"]

        await send_channel(ws, CHAT, do="cancel", run=confirm["run"])
        done = (await notices(ws, "done", run=confirm["run"]))[-1]

        assert done["outcome"] == "cancelled"
        assert hub.running.kernel.running("home", Home).reboots == 0
        (saved,) = (await result(ws, 1, "agent.conversation", id=session))["runs"]
        assert (saved["id"], saved["outcome"]) == (confirm["run"], "cancelled")


async def test_closing_the_socket_cancels_its_run(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(*rebooting())
        await ask(ws, "reboot the living room light")
        await notices(ws, "confirm")

    store = hub.assistant.agent_store
    async with asyncio.timeout(WAIT):
        while not (conversations := await store.conversations(1)):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    (run,) = await store.session_runs(conversations[0].id)
    assert run.outcome == "cancelled"


async def test_a_new_conversation_leaves_the_last_one_behind(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(say("Hi."))
        await ask(ws, "hello")
        first = (await notices(ws, "started"))[-1]["session"]
        await notices(ws, "done")

        await send_channel(ws, CHAT, do="new")
        status = (await notices(ws, "status"))[-1]

        assert status["session"] not in (None, first)
        assert status["runs"] == []


async def test_an_owner_reads_and_deletes_a_conversation(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(say("Hi."))
        await ask(ws, "hello")
        session = (await notices(ws, "done"))[0]["session"]

        (listed,) = await result(ws, 1, "agent.conversations")
        assert (listed["id"], listed["title"], listed["runs"]) == (session, "hello", 1)
        assert listed["client_name"] == "owner phone"
        detail = await result(ws, 2, "agent.conversation", id=session)
        assert [r["reply"] for r in detail["runs"]] == ["Hi."]

        assert await result(ws, 3, "agent.delete_conversation", id=session) is None

        assert await result(ws, 4, "agent.conversations") == []
        gone = (await call(ws, 5, "agent", "agent.conversation", id=session))[-1]
        assert gone["error"]["code"] == "not_found"


async def test_an_owner_reads_and_forgets_a_fact(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(calls(("remember", {"fact": "Likes tea."})), say("Noted."))
        await ask(ws, "remember that I like tea")
        await notices(ws, "done")

        (fact,) = await result(ws, 1, "agent.facts")
        assert fact["text"] == "Likes tea."

        assert await result(ws, 2, "agent.forget", id=fact["id"]) is None

        assert await result(ws, 3, "agent.facts") == []
        gone = (await call(ws, 4, "agent", "agent.forget", id=fact["id"]))[-1]
        assert gone["error"]["code"] == "not_found"


async def test_a_guest_is_refused_while_the_agent_is_for_owners(hub: Hub) -> None:
    ws, status = await opened(hub, "guest")
    async with ws:
        assert status["available"] is False
        assert status["reason"]["code"] == "permission_denied"
        assert (status["model"], status["runs"]) == (None, [])

        await ask(ws, "hello")
        refused = (await notices(ws, "done"))[-1]

        assert (refused["run"], refused["request"], refused["outcome"]) == ("", "r1", "error")
        facts = (await call(ws, 1, "agent", "agent.facts"))[-1]
        assert facts["error"]["code"] == "permission_denied"


async def test_a_guest_asks_once_owners_let_guests_in(tmp_path: Path) -> None:
    async with open_hub(tmp_path, guests=True) as hub:
        ws, status = await opened(hub, "guest")
        async with ws:
            assert (status["available"], status["model"]) == (True, None)
            hub.model.add(say("Hi."))
            await ask(ws, "hello")
            assert (await notices(ws, "done"))[-1]["outcome"] == "ok"


async def test_a_guest_asking_while_the_agent_is_off_gets_no_channel(tmp_path: Path) -> None:
    async with open_hub(tmp_path, guests=True) as hub:
        await hub.running.kernel.supervisor.set_enabled("agent", False)
        await hub.running.kernel.until_status("agent", "stopped")
        ws = await hub.running.connect(await hub.running.token("guest"))
        owner = await hub.running.connect(await hub.running.token())
        async with ws, owner:
            await receive_until(ws, "sync")
            await send_channel(ws, CHAT, do="ask", text="hello", request="r1")

            seen = await call(ws, 1, "notes.shopping", "notes.note.write", text="eggs")

            assert not any(m["type"] == "channel" for m in seen)
            await receive_until(owner, "sync")
            refused = (await call(owner, 1, "agent", "agent.facts"))[-1]
            assert refused["error"]["code"] == "unavailable"


async def test_a_bad_request_is_refused_with_its_problem(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        await send_channel(ws, CHAT, do="ask", request="r9")
        refused = (await notices(ws, "done"))[-1]
        assert (refused["request"], refused["outcome"]) == ("r9", "error")
        assert "text" in refused["error"]


async def test_a_bad_answer_to_a_confirmation_declines_it(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(*rebooting(), say("Left alone."))
        await ask(ws, "reboot the living room light")
        confirm = (await notices(ws, "confirm"))[-1]

        await ws.send(
            json.dumps({"type": "channel", "channel": CHAT, "reply": confirm["id"], "yes": 1})
        )
        await notices(ws, "done")

        assert hub.running.kernel.running("home", Home).reboots == 0


async def test_a_conversation_is_not_deleted_while_its_client_has_a_run(hub: Hub) -> None:
    ws, _ = await opened(hub)
    async with ws:
        hub.model.add(say("Hi."), *rebooting())
        await ask(ws, "hello")
        session = (await notices(ws, "done"))[0]["session"]
        await ask(ws, "reboot the living room light", request="r2")
        confirm = (await notices(ws, "confirm"))[-1]

        busy = (await call(ws, 1, "agent", "agent.delete_conversation", id=session))[-1]
        assert busy["error"]["code"] == "unavailable"

        await send_channel(ws, CHAT, do="cancel")
        await notices(ws, "done", run=confirm["run"])
        assert await result(ws, 2, "agent.delete_conversation", id=session) is None
        assert await result(ws, 3, "agent.conversations") == []


HISTORY = {
    "agent.conversations",
    "agent.conversation",
    "agent.delete_conversation",
    "agent.facts",
    "agent.forget",
}


async def test_the_history_operations_are_no_tools_and_no_steps(hub: Hub) -> None:
    hub.model.add(say("Hi."))
    ws, _ = await opened(hub)
    async with ws:
        await ask(ws, "hello")
        await notices(ws, "done")

    assert set(PLUGIN.operations) == HISTORY
    assert not any(spec.meta.agent or spec.meta.ui for spec in PLUGIN.operations.values())
    assert not {op.replace(".", "_") for op in HISTORY} & set(hub.model.tools(0))
