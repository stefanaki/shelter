"""The wire protocol over a real socket: sync, state, connection slices, calls, channels,
closing."""

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import httpx
import pytest
from fastapi import WebSocket
from live import (
    NOTES,
    WAIT,
    Running,
    call,
    closed_with,
    receive,
    receive_until,
    send_channel,
    serve,
    started,
    synced,
    texts,
)
from pydantic import JsonValue
from shelter import sessions
from shelter.config import Config, HubSettings
from shelter_core import ChannelClient, ConnectionUnavailable, OperationTimeout
from websockets.asyncio.client import ClientConnection
from websockets.exceptions import ConnectionClosed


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
        assert shopping["ranges"] == {"length": {"min": 0, "max": 100}}
        assert shopping["state"]["status"] == "live"


async def test_a_second_connection_of_a_plugin_carries_the_plugin_s_name(
    running: Running,
) -> None:
    added = await running.hub.connections.add("notes", {})
    await started(running.hub, added)
    ws, sync = await synced(running)
    async with ws:
        names = {c["id"]: c["name"] for c in sync["connections"]}
        assert names == {"notes": "Notes", added: "Notes"}


async def test_hello_names_the_client_the_hub_version_and_its_locale(tmp_path: Path) -> None:
    config = Config(hub=HubSettings(locale="el"))
    async with (
        serve(tmp_path, [NOTES], config) as running,
        await running.connect(await running.token()) as ws,
    ):
        hello = await receive(ws)
        assert hello["client"]["name"] == "owner phone"
        assert hello["version"]
        assert hello["locale"] == "el"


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
        self.client = None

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


async def test_the_hub_answers_every_ping_so_a_client_can_tell_its_socket_works(
    running: Running,
) -> None:
    ws, _ = await synced(running)
    async with ws:
        for _ in range(2):
            await send_channel(ws, "ping")
            pong = (await receive_until(ws, "channel"))[-1]
            assert pong == {"type": "channel", "channel": "ping"}
