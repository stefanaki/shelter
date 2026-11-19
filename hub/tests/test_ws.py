"""The wire protocol over a real socket: sync, state, connection slices, calls, channels,
closing."""

import asyncio
import json
import socket
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any, cast

import httpx
import pytest
import uvicorn
from fastapi import WebSocket
from pydantic import JsonValue
from shelter import sessions
from shelter.app import create_app
from shelter.channels import ChannelClient
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter.wire import WireMessage
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    EntityType,
    OperationTimeout,
    Plugin,
    Ref,
    Settings,
    action,
)
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed

WAIT = 5.0


class Note(EntityType):
    text: str


class NoteSettings(Settings):
    pass


class Notes(Connection[NoteSettings]):
    async def start(self) -> None:
        self.entities.add("shopping", Note, "Shopping", guests=True).set(Note(text="milk"))
        self.entities.add("diary", Note, "Diary").set(Note(text="secret"))

    @action("Write a note.", guests=True)
    async def write(self, note: Ref[Note], text: str) -> str:
        self.entities[note.local_id].set(Note(text=text))
        return text

    @action("Write a note many times at once.")
    async def burst(self, note: Ref[Note], times: int) -> None:
        for n in range(times):
            self.entities[note.local_id].set(Note(text=str(n)))

    @action("Add a note.")
    async def add(self, local_id: str) -> None:
        self.entities.add(local_id, Note, local_id.title(), guests=True).set(Note(text=""))

    @action("Do nothing.", guests=True)
    async def ping(self) -> None:
        pass


NOTES = Plugin("notes", "Notes", Notes, types=[Note])


class Running:
    def __init__(self, hub: Hub, port: int) -> None:
        self.hub = hub
        self.base = f"http://127.0.0.1:{port}"
        self.url = f"ws://127.0.0.1:{port}/api/ws"

    async def token(self, role: str = "owner") -> str:
        _, token = await self.hub.clients.create(
            f"{role} phone", "owner" if role == "owner" else "guest"
        )
        return token

    async def connect(self, token: str | None, *, origin: str | None = None) -> ClientConnection:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return await connect(
            self.url,
            additional_headers=headers,
            origin=origin,  # pyright: ignore[reportArgumentType]
        )


@pytest.fixture
async def running(tmp_path: Path) -> AsyncIterator[Running]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[NOTES])
    server = uvicorn.Server(uvicorn.Config(create_app(hub), log_config=None))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        serving = asyncio.create_task(server.serve(sockets=[sock]))
        async with asyncio.timeout(WAIT):
            while not server.started:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        await hub.connections.add("notes", {})
        await started(hub)
        try:
            yield Running(hub, sock.getsockname()[1])
        finally:
            server.should_exit = True
            await serving


async def started(hub: Hub) -> None:
    async with asyncio.timeout(WAIT):
        while hub.state.get("notes.diary") is None:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
        while (await hub.connections.get("notes")).status != "running":  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def receive(ws: ClientConnection) -> dict[str, Any]:
    async with asyncio.timeout(WAIT):
        message = json.loads(await ws.recv())
    # Every message the hub sends is a wire model.
    WireMessage.validate_python(message)
    return message


async def receive_until(ws: ClientConnection, kind: str, **match: object) -> list[dict[str, Any]]:
    """Messages up to and including the first `kind` one whose fields equal `match`."""
    seen: list[dict[str, Any]] = []
    while True:
        message = await receive(ws)
        seen.append(message)
        if message["type"] == kind and all(message.get(k) == v for k, v in match.items()):
            return seen


async def synced(running: Running, role: str = "owner") -> tuple[ClientConnection, dict[str, Any]]:
    ws = await running.connect(await running.token(role))
    hello = await receive(ws)
    assert hello["type"] == "hello"
    assert hello["client"]["role"] == role
    sync = await receive(ws)
    assert sync["type"] == "sync"
    return ws, sync


async def call(
    ws: ClientConnection, id: int | str, op: str, **args: object
) -> list[dict[str, Any]]:
    await ws.send(json.dumps({"type": "call", "id": id, "op": op, "args": args}))
    return await receive_until(ws, "result", id=id)


def texts(entities: list[dict[str, Any]]) -> dict[str, str]:
    return {e["id"]: e["state"]["value"]["text"] for e in entities}


async def test_an_owner_gets_hello_then_sync_of_every_connection_and_entity(
    running: Running,
) -> None:
    ws, sync = await synced(running)
    async with ws:
        (notes,) = sync["connections"]
        assert notes["id"] == "notes"
        assert notes["plugin"] == "notes"
        assert notes["name"] == "Notes"
        assert notes["status"] == "running"
        assert notes["health"] == {"level": "ok", "problem": None}
        assert texts(sync["entities"]) == {"notes.shopping": "milk", "notes.diary": "secret"}
        shopping = next(e for e in sync["entities"] if e["id"] == "notes.shopping")
        assert shopping["type"] == "notes.note"
        assert shopping["state"]["status"] == "live"


async def test_a_guest_sees_only_guest_entities_and_their_changes(running: Running) -> None:
    guest, sync = await synced(running, "guest")
    owner, _ = await synced(running)
    async with guest, owner:
        assert texts(sync["entities"]) == {"notes.shopping": "milk"}

        await call(owner, 1, "notes.write", note="notes.diary", text="more secrets")
        await call(owner, 2, "notes.write", note="notes.shopping", text="bread")
        seen = await receive_until(guest, "state", id="notes.shopping")

        assert all(m.get("id") != "notes.diary" for m in seen)
        assert seen[-1]["value"] == {"text": "bread"}


async def test_a_burst_of_changes_reaches_a_client_as_its_last_value(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        seen = await call(ws, 1, "notes.burst", note="notes.diary", times=50)
        seen += await call(ws, 2, "notes.write", note="notes.shopping", text="eggs")

        states = [m for m in seen if m["type"] == "state" and m["id"] == "notes.diary"]
        assert [s["value"] for s in states] == [{"text": "49"}]


async def test_a_connection_slice_replaces_what_a_client_knows_of_it(running: Running) -> None:
    owner, _ = await synced(running)
    guest, _ = await synced(running, "guest")
    async with owner, guest:
        await call(owner, 1, "notes.add", local_id="todo")
        slice_ = (await receive_until(owner, "connection", id="notes"))[-1]
        assert set(texts(slice_["entities"])) == {"notes.shopping", "notes.diary", "notes.todo"}
        guest_slice = (await receive_until(guest, "connection", id="notes"))[-1]
        assert set(texts(guest_slice["entities"])) == {"notes.shopping", "notes.todo"}

        await running.hub.connections.remove("notes")
        removed = (await receive_until(owner, "connection", id="notes", connection=None))[-1]
        assert removed["entities"] == []
        await receive_until(guest, "connection", id="notes", connection=None)


async def test_a_call_answers_with_its_result_or_an_error_code(running: Running) -> None:
    owner, _ = await synced(running)
    guest, _ = await synced(running, "guest")
    async with owner, guest:
        done = (await call(owner, "a", "notes.write", note="notes.shopping", text="tea"))[-1]
        assert done == {"type": "result", "id": "a", "ok": True, "result": "tea", "error": None}

        unknown = (await call(owner, 2, "notes.fly"))[-1]
        assert (unknown["ok"], unknown["error"]["code"]) == (False, "not_found")
        hidden = (await call(guest, 3, "notes.write", note="notes.diary", text="x"))[-1]
        assert hidden["error"]["code"] == "permission_denied"
        bad = (await call(owner, 4, "notes.write", note="notes.shopping"))[-1]
        assert bad["error"]["code"] == "invalid_arguments"

        await owner.send(json.dumps({"type": "call", "id": 5, "args": {}}))
        assert (await receive_until(owner, "result", id=5))[-1]["error"]["code"] == (
            "invalid_arguments"
        )


async def test_revoking_a_client_closes_its_sockets(running: Running) -> None:
    ws, _ = await synced(running)
    (client,) = running.hub.clients.list()
    await running.hub.clients.revoke(client.id)
    with pytest.raises(ConnectionClosed) as closed:
        while True:
            await receive(ws)
    assert closed.value.rcvd is not None
    assert closed.value.rcvd.code == 4401


async def test_a_socket_without_a_token_is_closed_as_not_paired(running: Running) -> None:
    ws = await running.connect(None)
    with pytest.raises(ConnectionClosed) as closed:
        await receive(ws)
    assert closed.value.rcvd is not None
    assert closed.value.rcvd.code == 4401


async def test_a_cross_origin_socket_is_refused(running: Running) -> None:
    ws = await running.connect(await running.token(), origin="https://evil.example")
    with pytest.raises(ConnectionClosed) as closed:
        await receive(ws)
    assert closed.value.rcvd is not None
    assert closed.value.rcvd.code == 4403


async def closed_with(ws: ClientConnection) -> int:
    """Read until the hub closes the socket; the close code it sent."""
    with pytest.raises(ConnectionClosed) as closed:
        while True:
            await receive(ws)
    assert closed.value.rcvd is not None
    return closed.value.rcvd.code


async def test_a_client_that_takes_no_message_is_closed(
    running: Running, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sessions, "SEND_TIMEOUT", 0.1)
    client, _ = await running.hub.clients.create("phone", "owner")
    # It takes hello and sync, then sends a call: the writer times out on its result.
    socket = _Socket(takes=2, says=[{"type": "call", "id": 1, "op": "notes.ping"}])

    async with asyncio.timeout(WAIT):
        await running.hub.sessions.serve(cast(WebSocket, socket), client)

    assert socket.taken == 2
    assert socket.closed == 1013


async def test_a_client_revoked_before_its_session_starts_is_closed(running: Running) -> None:
    client, _ = await running.hub.clients.create("phone", "owner")
    await running.hub.clients.revoke(client.id)
    socket = _Socket()

    async with asyncio.timeout(WAIT):
        await running.hub.sessions.serve(cast(WebSocket, socket), client)

    assert socket.closed == 4401


async def test_revoking_over_the_admin_socket_closes_the_client_s_sockets(
    running: Running,
) -> None:
    ws, _ = await synced(running)
    (client,) = running.hub.clients.list()
    transport = httpx.AsyncHTTPTransport(uds=str(running.hub.paths.admin_socket))
    async with httpx.AsyncClient(transport=transport, base_url="http://hub") as admin:
        response = await admin.post(f"/clients/{client.id}/revoke")
        assert response.status_code == 204

    assert await closed_with(ws) == 4401


class _Socket:
    """A socket whose client takes `takes` messages, then no more, and sends `says`."""

    def __init__(self, takes: int = 0, says: list[dict[str, Any]] | None = None) -> None:
        self.takes = takes
        self.says = [json.dumps(m) for m in says or []]
        self.taken = 0
        self.closed: int | None = None

    async def send_text(self, text: str) -> None:
        if self.taken == self.takes:
            await asyncio.Event().wait()
        self.taken += 1

    async def receive(self) -> dict[str, Any]:
        if self.says:
            return {"type": "websocket.receive", "text": self.says.pop(0)}
        await asyncio.Event().wait()
        raise AssertionError("unreachable")

    async def close(self, code: int) -> None:
        self.closed = code


async def test_a_call_without_its_type_is_refused(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        await ws.send(json.dumps({"id": 1, "op": "notes.ping", "args": {}}))
        refused = (await receive_until(ws, "result", id=1))[-1]
        assert refused["error"]["code"] == "invalid_arguments"


# -- channels --


class Recorder:
    """A channel handler that keeps what it is told."""

    def __init__(self) -> None:
        self.events: asyncio.Queue[tuple[str, ChannelClient, dict[str, JsonValue] | None]] = (
            asyncio.Queue()
        )

    def opened(self, client: ChannelClient, hello: dict[str, JsonValue]) -> None:
        self.events.put_nowait(("opened", client, hello))

    def message(self, client: ChannelClient, msg: dict[str, JsonValue]) -> None:
        self.events.put_nowait(("message", client, msg))

    def closed(self, client: ChannelClient) -> None:
        self.events.put_nowait(("closed", client, None))

    async def next(self) -> tuple[str, ChannelClient, dict[str, JsonValue] | None]:
        async with asyncio.timeout(WAIT):
            return await self.events.get()


async def send_channel(ws: ClientConnection, channel: str, **body: object) -> None:
    await ws.send(json.dumps({"type": "channel", "channel": channel, **body}))


async def opened(ws: ClientConnection, recorder: Recorder) -> ChannelClient:
    await send_channel(ws, "tv", profile="webos22")
    event, client, hello = await recorder.next()
    assert (event, hello) == ("opened", {"profile": "webos22"})
    return client


async def test_a_channel_opens_with_its_first_message_and_closes_with_the_socket(
    running: Running,
) -> None:
    recorder = Recorder()
    running.hub.channels.register("tv", recorder)
    ws, _ = await synced(running)
    async with ws:
        client = await opened(ws, recorder)
        assert (client.name, client.role) == ("owner phone", "owner")

        await send_channel(ws, "tv", state="playing")
        assert await recorder.next() == ("message", client, {"state": "playing"})
        client.send("tv", {"volume": 12})
        assert (await receive_until(ws, "channel"))[-1] == {
            "type": "channel",
            "channel": "tv",
            "volume": 12,
        }

    assert await recorder.next() == ("closed", client, None)


async def test_a_request_on_a_channel_gets_the_client_s_reply(running: Running) -> None:
    recorder = Recorder()
    running.hub.channels.register("tv", recorder)
    ws, _ = await synced(running)
    async with ws:
        client = await opened(ws, recorder)
        asking = asyncio.create_task(client.request("tv", {"command": "play"}, timeout=WAIT))

        request = (await receive_until(ws, "channel"))[-1]
        assert request["command"] == "play"
        await send_channel(ws, "tv", reply=request["id"], ok=True)

        assert await asking == {"ok": True}
        # A reply is the request's answer, not a message to the handler.
        assert recorder.events.empty()


async def test_a_request_without_a_reply_times_out(running: Running) -> None:
    recorder = Recorder()
    running.hub.channels.register("tv", recorder)
    ws, _ = await synced(running)
    async with ws:
        client = await opened(ws, recorder)

        with pytest.raises(OperationTimeout):
            await client.request("tv", {"command": "play"}, timeout=0.1)


async def test_a_request_fails_when_the_client_s_socket_closes(running: Running) -> None:
    recorder = Recorder()
    running.hub.channels.register("tv", recorder)
    ws, _ = await synced(running)
    client = await opened(ws, recorder)
    asking = asyncio.create_task(client.request("tv", {"command": "play"}, timeout=WAIT))
    await receive_until(ws, "channel")

    await ws.close()

    with pytest.raises(ConnectionUnavailable):
        await asking
    with pytest.raises(ConnectionUnavailable):
        await client.request("tv", {"command": "stop"}, timeout=WAIT)


async def test_a_broadcast_reaches_the_clients_of_a_role_that_opened_the_channel(
    running: Running,
) -> None:
    recorder = Recorder()
    running.hub.channels.register("tv", recorder)
    owner, _ = await synced(running)
    guest, _ = await synced(running, "guest")
    other, _ = await synced(running)
    async with owner, guest, other:
        await opened(owner, recorder)
        await send_channel(guest, "tv")
        await recorder.next()

        running.hub.channels.broadcast("tv", {"n": 1}, role="owner")
        running.hub.channels.broadcast("tv", {"n": 2})

        assert [m["n"] for m in await receive_until(owner, "channel", n=2)] == [1, 2]
        assert [m["n"] for m in await receive_until(guest, "channel")] == [2]
        # `other` never opened the channel: the result comes with nothing before it.
        assert [m["type"] for m in await call(other, 1, "notes.ping")] == ["result"]


async def test_pending_pairings_reach_owners_on_the_pairing_channel(running: Running) -> None:
    owner, _ = await synced(running)
    guest, _ = await synced(running, "guest")
    async with owner, guest, httpx.AsyncClient(base_url=running.base) as http:
        await send_channel(owner, "pairing")
        await send_channel(guest, "pairing")
        first = (await receive_until(owner, "channel", channel="pairing"))[-1]
        assert first["pending"] == []

        started = (await http.post("/api/pair", json={"name": "Tablet"})).json()

        notice = (await receive_until(owner, "channel", channel="pairing"))[-1]
        (pending,) = notice["pending"]
        assert (pending["code"], pending["name"]) == (started["code"], "Tablet")
        assert "secret" not in pending
        # Broadcasts reach every outbox at once: a guest's would come before this result.
        assert all(m["type"] != "channel" for m in await call(guest, 1, "notes.ping"))

        running.hub.pairing.deny(started["code"])
        notice = (await receive_until(owner, "channel", channel="pairing"))[-1]
        assert notice["pending"] == []
