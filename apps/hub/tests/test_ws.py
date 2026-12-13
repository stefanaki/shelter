import asyncio
import json
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping
from pathlib import Path
from typing import Any

import pytest
from built_uis import at, build_ui
from live import (
    NOTES,
    WAIT,
    Running,
    assemble,
    call,
    closed_with,
    receive,
    receive_until,
    serve,
    started,
    synced,
    texts,
)
from shelter.sessions import session
from shelter.uis import SDK_MAJOR
from supervision import supervising, until


@pytest.fixture
async def running(tmp_path: Path) -> AsyncGenerator[Running]:
    async with serve(tmp_path) as running:
        yield running


async def test_an_owner_gets_hello_then_sync_of_every_connection_and_entity(
    running: Running,
) -> None:
    ws, sync, states = await synced(running)
    async with ws:
        (notes,) = sync["connections"]
        assert notes == {
            "id": "notes",
            "plugin": "notes",
            "plugin_name": "Notes",
            "name": "Notes",
            "status": "running",
            "health": {"level": "ok", "problem": None},
            "ui": None,
        }
        shopping = next(e for e in sync["entities"] if e["id"] == "notes.shopping")
        assert shopping == {
            "id": "notes.shopping",
            "connection": "notes",
            "name": "Shopping",
            "types": ["notes.note"],
            "guests": True,
        }
        assert texts(states) == {"notes.shopping": "milk", "notes.diary": "secret"}
        assert states["notes.shopping"]["status"] == "live"


async def test_a_connection_is_named_as_a_person_reads_it_and_as_its_owner_renames_it(
    running: Running,
) -> None:
    added = await running.hub.supervisor.add("notes", {})
    await started(running.hub, added)
    ws, sync, _ = await synced(running)
    async with ws:
        names = {c["id"]: c["name"] for c in sync["connections"]}
        assert names == {"notes": "Notes", added: "Notes · 2"}

        await running.hub.supervisor.rename(added, "Shopping")
        renamed = (await receive_until(ws, "connection", id=added))[-1]
        assert renamed["connection"]["name"] == "Shopping"


async def test_hello_names_the_client_the_hub_version_and_its_locale(tmp_path: Path) -> None:
    async with (
        serve(tmp_path, locale="el") as running,
        await running.connect(await running.token()) as ws,
    ):
        hello = await receive(ws)
        assert hello["client"]["name"] == "owner phone"
        assert hello["version"] == "0.1.0"
        assert hello["locale"] == "el"


async def test_a_guest_sees_only_guest_entities_and_their_changes(running: Running) -> None:
    guest, sync, states = await synced(running, "guest")
    owner, _, _ = await synced(running)
    async with guest, owner:
        assert [e["id"] for e in sync["entities"]] == ["notes.shopping"]
        assert texts(states) == {"notes.shopping": "milk"}

        await call(owner, 1, "notes.diary", "notes.note.write", text="more secrets")
        await call(owner, 2, "notes.shopping", "notes.note.write", text="bread")
        seen = await receive_until(guest, "state", id="notes.shopping")

        assert all(m.get("id") != "notes.diary" for m in seen)
        assert seen[-1]["value"] == {"text": "bread"}


async def test_a_guest_sees_the_level_of_a_connection_s_health_without_its_problem(
    running: Running,
) -> None:
    await running.hub.supervisor.add("notes", {"problem": "10.0.0.2 is down"}, connection="away")
    await started(running.hub, "away")
    guest, guest_sync, _ = await synced(running, "guest")
    owner, owner_sync, _ = await synced(running)
    async with guest, owner:
        owner_health = {c["id"]: c["health"] for c in owner_sync["connections"]}
        assert owner_health["away"] == {"level": "degraded", "problem": "10.0.0.2 is down"}
        guest_health = {c["id"]: c["health"] for c in guest_sync["connections"]}
        assert guest_health["away"] == {"level": "degraded", "problem": None}


async def test_an_event_reaches_every_client_that_sees_its_entity(running: Running) -> None:
    guest, _, _ = await synced(running, "guest")
    owner, _, _ = await synced(running)
    async with guest, owner:
        by_owner = await call(owner, 1, "notes.shopping", "notes.note.press", times=2)
        by_guest = await receive_until(guest, "event")

        event = {
            "type": "event",
            "entity": "notes.shopping",
            "event": "notes.pressed",
            "data": {"times": 2},
        }
        assert _events(by_owner) == [event]
        assert _events(by_guest) == [event]


async def test_a_guest_gets_no_event_of_an_entity_it_may_not_see(running: Running) -> None:
    guest, _, _ = await synced(running, "guest")
    owner, _, _ = await synced(running)
    async with guest, owner:
        by_owner = await call(owner, 1, "notes.diary", "notes.note.press")
        by_owner += await call(owner, 2, "notes.shopping", "notes.note.press", times=3)
        by_guest = await receive_until(guest, "event")

        assert [e["entity"] for e in _events(by_owner)] == ["notes.diary", "notes.shopping"]
        assert [(e["entity"], e["data"]) for e in _events(by_guest)] == [
            ("notes.shopping", {"times": 3})
        ]


async def test_a_burst_of_changes_reaches_a_client_as_its_last_value(running: Running) -> None:
    ws, _, _ = await synced(running)
    async with ws:
        seen = await call(ws, 1, "notes.diary", "notes.note.burst", times=50)
        seen += await call(ws, 2, "notes.shopping", "notes.note.write", text="eggs")

        states = [m for m in seen if m["type"] == "state" and m["id"] == "notes.diary"]
        assert [s["value"] for s in states] == [{"text": "49"}]


async def test_a_connection_slice_replaces_what_a_client_knows_of_it(running: Running) -> None:
    owner, _, _ = await synced(running)
    guest, _, _ = await synced(running, "guest")
    async with owner, guest:
        await call(owner, 1, "notes", "notes.add_note", local_id="todo")
        slice_ = (await receive_until(owner, "connection", id="notes"))[-1]
        assert {e["id"] for e in slice_["entities"]} == {
            "notes.shopping",
            "notes.diary",
            "notes.todo",
        }
        guest_slice = (await receive_until(guest, "connection", id="notes"))[-1]
        assert {e["id"] for e in guest_slice["entities"]} == {"notes.shopping", "notes.todo"}

        await running.hub.supervisor.remove("notes")
        removed = (await receive_until(owner, "connection", id="notes", connection=None))[-1]
        assert removed["entities"] == []
        await receive_until(guest, "connection", id="notes", connection=None)


async def test_a_state_follows_a_slice_for_each_of_its_entities(running: Running) -> None:
    owner, _, _ = await synced(running)
    async with owner:
        await running.hub.supervisor.set_enabled("notes", False)
        stopped = (await receive_until(owner, "connection", id="notes"))[-1]
        assert stopped["connection"]["status"] == "stopped"
        assert stopped["entities"] == []

        await running.hub.supervisor.set_enabled("notes", True)
        seen = await receive_until(owner, "connection", id="notes")
        while not seen[-1].get("entities"):
            seen += await receive_until(owner, "connection", id="notes")
        while texts(_states_after(seen)) != {"notes.shopping": "milk", "notes.diary": "secret"}:
            seen.append(await receive(owner))


async def test_a_guest_override_brings_an_entity_and_its_state_to_guests(
    running: Running,
) -> None:
    guest, _, _ = await synced(running, "guest")
    async with guest:
        await running.hub.supervisor.set_guests("notes.diary", True)

        seen = await receive_until(guest, "connection", id="notes")
        assert {e["id"] for e in seen[-1]["entities"]} == {"notes.shopping", "notes.diary"}
        while "notes.diary" not in _states_after(seen):
            seen.append(await receive(guest))
        assert texts(_states_after(seen))["notes.diary"] == "secret"


async def test_a_call_answers_with_its_result_or_an_error_code(running: Running) -> None:
    owner, _, _ = await synced(running)
    guest, _, _ = await synced(running, "guest")
    async with owner, guest:
        done = (await call(owner, "a", "notes.shopping", "notes.note.write", text="tea"))[-1]
        assert done == {"type": "result", "id": "a", "ok": True, "result": "tea", "error": None}

        unknown = (await call(owner, 2, "notes", "notes.fly"))[-1]
        assert (unknown["ok"], unknown["error"]["code"]) == (False, "not_found")
        hidden = (await call(guest, 3, "notes.diary", "notes.note.write", text="x"))[-1]
        assert hidden["error"]["code"] == "permission_denied"
        owners_only = (await call(guest, 4, "notes.shopping", "notes.note.burst", times=1))[-1]
        assert owners_only["error"]["code"] == "permission_denied"
        bad = (await call(owner, 5, "notes.shopping", "notes.note.write"))[-1]
        assert bad["error"]["code"] == "invalid_arguments"
        assert bad["error"]["issues"][0]["loc"] == ["text"]

        await owner.send(json.dumps({"type": "call", "id": 6, "op": "notes.ping"}))
        missing = (await receive_until(owner, "result", id=6))[-1]
        assert missing["error"]["code"] == "invalid_arguments"


async def test_a_call_without_its_type_is_refused(running: Running) -> None:
    ws, _, _ = await synced(running)
    async with ws:
        message: dict[str, object] = {"id": 1, "target": "notes", "op": "notes.ping", "args": {}}
        await ws.send(json.dumps(message))
        refused = (await receive_until(ws, "result", id=1))[-1]
        assert refused["error"]["code"] == "invalid_arguments"


async def test_a_guest_gets_only_the_pages_for_guests(tmp_path: Path) -> None:
    pages = [
        {"id": "shopping", "title": "Shopping", "icon": "basket", "guests": True},
        {"id": "diary", "title": {"en": "Diary", "el": "Ημερολόγιο"}, "icon": None},
    ]
    ui = build_ui(tmp_path / "notes-ui", pages=pages)
    async with serve(tmp_path, locate_ui=at(ui)) as running:
        owner, owner_sync, _ = await synced(running)
        guest, guest_sync, _ = await synced(running, "guest")
        async with owner, guest:
            (seen,) = owner_sync["connections"]
            assert [p["id"] for p in seen["ui"]["pages"]] == ["shopping", "diary"]
            (seen,) = guest_sync["connections"]
            assert seen["ui"]["entry"] == "/plugins/notes/ui/index-1a2b.js"
            assert [p["id"] for p in seen["ui"]["pages"]] == ["shopping"]


async def test_a_stopped_connection_keeps_its_ui(tmp_path: Path) -> None:
    ui = build_ui(tmp_path / "notes-ui")
    async with serve(tmp_path, locate_ui=at(ui)) as running:
        owner, sync, _ = await synced(running)
        async with owner:
            (notes,) = sync["connections"]
            assert notes["ui"] == {
                "entry": "/plugins/notes/ui/index-1a2b.js",
                "css": ["/plugins/notes/ui/index-5e6f.css"],
                "pages": [],
            }
            await running.hub.supervisor.set_enabled("notes", False)
            stopped = (await receive_until(owner, "connection", id="notes"))[-1]
            assert stopped["connection"]["ui"] == notes["ui"]


async def test_a_health_that_changes_on_its_own_reaches_the_clients(tmp_path: Path) -> None:
    async with serve(tmp_path, health_every=0.01) as running:
        owner, sync, _ = await synced(running)
        async with owner:
            (notes,) = sync["connections"]
            assert notes["health"] == {"level": "ok", "problem": None}

            await running.hub.call("notes", "notes.complain", {"problem": "no account"})

            told = (await receive_until(owner, "connection", id="notes"))[-1]
            assert told["connection"]["health"] == {"level": "degraded", "problem": "no account"}


async def test_a_broken_ui_is_not_sent_and_a_guest_gets_its_health_level_only(
    tmp_path: Path,
) -> None:
    ui = build_ui(tmp_path / "notes-ui", sdk=SDK_MAJOR - 1)
    async with serve(tmp_path, locate_ui=at(ui)) as running:
        owner, sync, _ = await synced(running)
        async with owner:
            (notes,) = sync["connections"]
            assert notes["ui"] is None
            assert notes["health"]["level"] == "degraded"
            assert f"built for SDK v{SDK_MAJOR - 1}" in notes["health"]["problem"]
        guest, sync, _ = await synced(running, "guest")
        async with guest:
            (notes,) = sync["connections"]
            assert notes["health"] == {"level": "degraded", "problem": None}


async def test_a_plugin_without_a_built_ui_sends_none(running: Running) -> None:
    owner, sync, _ = await synced(running)
    async with owner:
        (notes,) = sync["connections"]
        assert notes["ui"] is None
        assert notes["health"] == {"level": "ok", "problem": None}


async def test_a_guest_sees_a_connection_through_a_page_for_guests(tmp_path: Path) -> None:
    page = {"id": "board", "title": "Board", "icon": None, "guests": True}
    ui = build_ui(tmp_path / "notes-ui", pages=[page])
    async with serve(tmp_path, locate_ui=at(ui)) as running:
        await running.hub.supervisor.set_guests("notes.shopping", False)
        guest, sync, _ = await synced(running, "guest")
        async with guest:
            assert sync["entities"] == []
            assert [c["id"] for c in sync["connections"]] == ["notes"]


async def test_a_guest_page_of_a_connection_that_does_not_run_shows_nothing(
    tmp_path: Path,
) -> None:
    page = {"id": "board", "title": "Board", "icon": None, "guests": True}
    ui = build_ui(tmp_path / "notes-ui", pages=[page])
    async with serve(tmp_path, locate_ui=at(ui)) as running:
        await running.hub.supervisor.set_guests("notes.shopping", False)
        guest, _, _ = await synced(running, "guest")
        async with guest:
            await running.hub.supervisor.set_enabled("notes", False)
            await receive_until(guest, "connection", id="notes", connection=None)

        guest, sync, _ = await synced(running, "guest")
        async with guest:
            assert sync == {"type": "sync", "connections": [], "entities": []}


async def test_a_guest_override_turned_off_takes_an_entity_and_its_news_from_guests(
    running: Running,
) -> None:
    guest, _, _ = await synced(running, "guest")
    owner, _, _ = await synced(running)
    async with guest, owner:
        await running.hub.supervisor.set_guests("notes.shopping", False)
        slice_ = (await receive_until(guest, "connection", id="notes"))[-1]
        assert (slice_["connection"], slice_["entities"]) == (None, [])

        await call(owner, 1, "notes.shopping", "notes.note.write", text="tea")
        await call(owner, 2, "notes.shopping", "notes.note.press")
        seen = await call(guest, 3, "notes", "notes.ping")

        assert [m["type"] for m in seen] == ["result"]


async def test_a_guest_does_not_see_a_connection_without_an_entity_or_a_page_for_it(
    running: Running,
) -> None:
    await running.hub.supervisor.set_guests("notes.shopping", False)
    guest, sync, _ = await synced(running, "guest")
    async with guest:
        assert sync == {"type": "sync", "connections": [], "entities": []}


async def test_revoking_a_client_closes_its_sockets(running: Running) -> None:
    ws, _, _ = await synced(running)
    (client,) = running.hub.clients.list()
    await running.hub.clients.revoke(client.id)
    assert await closed_with(ws) == 4401


async def test_a_socket_without_a_token_is_closed_as_not_paired(running: Running) -> None:
    ws = await running.connect(None)
    assert await closed_with(ws) == 4401


async def test_a_cross_origin_socket_is_refused(running: Running) -> None:
    ws = await running.connect(await running.token(), origin="https://evil.example")
    assert await closed_with(ws) == 4403


async def test_a_socket_through_a_proxy_on_this_machine_is_the_hub_s_own_origin(
    running: Running,
) -> None:
    forwarded = {
        "X-Forwarded-Host": "hub.example",
        "X-Forwarded-Proto": "https",
        "X-Forwarded-For": "203.0.113.7",
    }
    token = await running.token()

    ws = await running.connect(token, origin="https://hub.example", forwarded=forwarded)
    async with ws:
        assert (await receive(ws))["type"] == "hello"

    unforwarded = await running.connect(token, origin="https://hub.example")
    assert await closed_with(unforwarded) == 4403


async def test_a_client_that_takes_no_message_is_closed(
    running: Running, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(session, "SEND_TIMEOUT", 0.1)
    client, _ = await running.hub.clients.create("phone", "owner")
    call = {"type": "call", "id": 1, "target": "notes", "op": "notes.ping"}
    # It takes hello, sync and the two states, then sends a call: the writer times out on
    # its result.
    socket = _Socket(takes=4, says=[call])

    async with asyncio.timeout(WAIT):
        await running.sessions.serve(socket, client)

    assert socket.taken == 4
    assert socket.closed == 1013


async def test_an_idle_client_is_closed(running: Running, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(session, "IDLE_TIMEOUT", 0.1)
    client, _ = await running.hub.clients.create("phone", "owner")
    socket = _Socket(takes=10)

    async with asyncio.timeout(WAIT):
        await running.sessions.serve(socket, client)

    assert socket.closed == 1013


async def test_excess_concurrent_calls_are_refused(
    running: Running, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(session, "MAX_IN_FLIGHT_CALLS", 0)
    ws, _, _ = await synced(running)
    async with ws:
        refused = (await call(ws, 1, "notes", "notes.ping"))[-1]
        assert refused["ok"] is False
        assert refused["error"]["code"] == "failed"


async def test_a_client_revoked_before_its_session_starts_is_closed(running: Running) -> None:
    client, _ = await running.hub.clients.create("phone", "owner")
    await running.hub.clients.revoke(client.id)
    socket = _Socket()

    async with asyncio.timeout(WAIT):
        await running.sessions.serve(socket, client)

    assert socket.closed == 4401


async def test_a_client_that_lets_too_many_messages_pile_up_is_closed(
    running: Running, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(session, "QUEUE_LIMIT", 2)
    client, _ = await running.hub.clients.create("phone", "owner")
    # It takes hello, sync and the two states, then no more.
    socket = _Socket(takes=4)

    async with asyncio.timeout(WAIT), asyncio.TaskGroup() as tasks:
        serving = tasks.create_task(running.sessions.serve(socket, client))
        await until(socket.has_taken(4))
        for _ in range(5):
            await running.hub.call("notes.shopping", "notes.note.press")
        await serving

    assert socket.closed == 1013


async def test_sessions_hear_of_nothing_once_they_stop_running(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES]) as hub:
        await hub.supervisor.add("notes", {})
        await started(hub, "notes")
        sessions = assemble(hub)
        client, _ = await hub.clients.create("phone", "owner")
        socket = _Socket(takes=100)

        async with asyncio.TaskGroup() as tasks:
            async with sessions.running():
                serving = tasks.create_task(sessions.serve(socket, client))
                await until(socket.has_taken(4))
            await hub.call("notes.shopping", "notes.note.write", {"text": "tea"})
            await hub.supervisor.set_guests("notes.diary", True)
            await hub.clients.revoke(client.id)
            await asyncio.sleep(0.1)

            assert (socket.taken, socket.closed) == (4, None)
            serving.cancel()


class _Socket:
    """A socket whose client takes `takes` messages, then no more, and sends `says`."""

    def __init__(self, takes: int = 0, says: list[dict[str, Any]] | None = None) -> None:
        self.takes = takes
        self.says = [json.dumps(m) for m in says or []]
        self.taken = 0
        self.closed: int | None = None
        self.client = None

    async def send_text(self, data: str) -> None:
        if self.taken == self.takes:
            await asyncio.Event().wait()
        self.taken += 1

    async def receive(self) -> Mapping[str, object]:
        if self.says:
            return {"type": "websocket.receive", "text": self.says.pop(0)}
        await asyncio.Event().wait()
        raise AssertionError("unreachable")

    async def close(self, code: int = 1000) -> None:
        self.closed = code

    def has_taken(self, taken: int) -> Callable[[], Awaitable[bool]]:
        async def check() -> bool:
            return self.taken == taken

        return check


def _events(seen: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [m for m in seen if m["type"] == "event"]


def _states_after(seen: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """The states that follow the last `connection` message in `seen`, by entity id."""
    last = max(i for i, m in enumerate(seen) if m["type"] == "connection")
    return {m["id"]: m for m in seen[last + 1 :] if m["type"] == "state"}
