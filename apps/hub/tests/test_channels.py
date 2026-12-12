import asyncio
import json
import time
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any

import pytest
from hub_ops import add_hub_operations
from live import WAIT, Running, call, receive_until, send_channel, serve, synced
from pydantic import JsonValue
from shelter.auth import Client, Pairing, PairingRequest
from shelter.channels import Channels, SocketClient, add_hub_channels
from shelter.sessions import Outbox
from shelter.wire import ChannelMessage
from shelter_core import ChannelClient, ConnectionUnavailable, OperationTimeout, PluginContractError
from websockets.asyncio.client import ClientConnection

type Heard = tuple[str, ChannelClient, dict[str, JsonValue] | None]


@pytest.fixture
async def running(tmp_path: Path) -> AsyncGenerator[Running]:
    async with serve(tmp_path) as running:
        yield running


class Recorder:
    """A channel handler that keeps what it is told."""

    def __init__(self) -> None:
        self.heard: asyncio.Queue[Heard] = asyncio.Queue()

    def opened(self, client: ChannelClient, hello: dict[str, JsonValue]) -> None:
        self.heard.put_nowait(("opened", client, hello))

    def message(self, client: ChannelClient, msg: dict[str, JsonValue]) -> None:
        self.heard.put_nowait(("message", client, msg))

    def closed(self, client: ChannelClient) -> None:
        self.heard.put_nowait(("closed", client, None))

    async def next(self) -> Heard:
        async with asyncio.timeout(WAIT):
            return await self.heard.get()


def recording(running: Running) -> Recorder:
    recorder = Recorder()
    running.hub.supervisor.channels.register("tv", recorder)
    return recorder


async def opened(ws: ClientConnection, recorder: Recorder) -> ChannelClient:
    await send_channel(ws, "tv", profile="webos22")
    event, client, hello = await recorder.next()
    assert (event, hello) == ("opened", {"profile": "webos22"})
    return client


async def test_a_client_behind_a_proxy_on_this_machine_has_the_address_it_forwards_for(
    running: Running,
) -> None:
    recorder = recording(running)
    # The client's own claim comes first; the proxy appends the peer it saw.
    forwarded = {"X-Forwarded-For": "10.9.9.9, 192.168.1.40"}
    ws = await running.connect(await running.token(), forwarded=forwarded)
    async with ws:
        await receive_until(ws, "sync")
        client = await opened(ws, recorder)

    assert client.address == "192.168.1.40"


async def test_a_channel_opens_with_its_first_message_and_closes_with_the_socket(
    running: Running,
) -> None:
    recorder = recording(running)
    ws, _, _ = await synced(running)
    async with ws:
        client = await opened(ws, recorder)
        assert (client.name, client.role, client.address) == ("owner phone", "owner", "127.0.0.1")

        await send_channel(ws, "tv", state="playing")
        assert await recorder.next() == ("message", client, {"state": "playing"})
        client.send("tv", {"volume": 12})
        assert (await receive_until(ws, "channel"))[-1] == {
            "type": "channel",
            "channel": "tv",
            "volume": 12,
        }

    assert await recorder.next() == ("closed", client, None)


async def test_a_message_on_an_unknown_channel_is_dropped(running: Running) -> None:
    ws, _, _ = await synced(running)
    async with ws:
        await send_channel(ws, "nowhere", n=1)

        assert [m["type"] for m in await call(ws, 1, "notes", "notes.ping")] == ["result"]


async def test_a_failing_handler_does_not_end_the_session(
    running: Running, caplog: pytest.LogCaptureFixture
) -> None:
    class Failing(Recorder):
        def opened(self, client: ChannelClient, hello: dict[str, JsonValue]) -> None:
            raise RuntimeError("broken")

    running.hub.supervisor.channels.register("tv", Failing())
    ws, _, _ = await synced(running)
    async with ws:
        await send_channel(ws, "tv")

        assert (await call(ws, 1, "notes", "notes.ping"))[-1]["ok"]
    failed = [r.getMessage() for r in caplog.records if r.name == "shelter.channels.channels"]
    assert failed == ["handler of channel tv failed"]


async def test_a_request_on_a_channel_gets_the_client_s_reply(running: Running) -> None:
    recorder = recording(running)
    ws, _, _ = await synced(running)
    async with ws, asyncio.TaskGroup() as tasks:
        client = await opened(ws, recorder)
        asking = tasks.create_task(client.request("tv", {"command": "play"}, timeout=WAIT))

        request = (await receive_until(ws, "channel"))[-1]
        assert request["command"] == "play"
        await send_channel(ws, "tv", reply=request["id"], ok=True)

        assert await asking == {"ok": True}
        # A reply is the request's answer, not a message to the handler.
        assert recorder.heard.empty()


async def test_a_request_without_a_reply_times_out(running: Running) -> None:
    recorder = recording(running)
    ws, _, _ = await synced(running)
    async with ws:
        client = await opened(ws, recorder)

        with pytest.raises(OperationTimeout):
            await client.request("tv", {"command": "play"}, timeout=0.1)


async def test_a_request_fails_when_the_client_s_socket_closes(running: Running) -> None:
    recorder = recording(running)
    ws, _, _ = await synced(running)
    client = await opened(ws, recorder)
    with pytest.raises(ExceptionGroup) as failed:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(client.request("tv", {"command": "play"}, timeout=WAIT))
            await receive_until(ws, "channel")
            await ws.close()

    assert failed.group_contains(ConnectionUnavailable)
    with pytest.raises(ConnectionUnavailable):
        await client.request("tv", {"command": "stop"}, timeout=WAIT)


async def test_a_channel_is_registered_once(running: Running) -> None:
    recording(running)

    with pytest.raises(PluginContractError):
        running.hub.supervisor.channels.register("tv", Recorder())


async def test_a_removed_channel_is_free_to_register_again(running: Running) -> None:
    channels = running.hub.supervisor.channels
    remove = channels.register("tv", Recorder())
    remove()
    recorder = recording(running)
    ws, _, _ = await synced(running)
    async with ws:
        await opened(ws, recorder)
        # A remover that ran already leaves the newer handler alone.
        remove()

        await send_channel(ws, "tv", n=1)
        assert (await recorder.next())[2] == {"n": 1}


async def test_the_hub_answers_every_ping_so_a_client_can_tell_its_socket_works(
    running: Running,
) -> None:
    ws, _, _ = await synced(running)
    async with ws:
        for _ in range(2):
            await send_channel(ws, "ping")
            pong = (await receive_until(ws, "channel"))[-1]
            assert pong == {"type": "channel", "channel": "ping"}


async def test_pending_pairings_reach_owners_on_the_pairing_channel(running: Running) -> None:
    owner, _, _ = await synced(running)
    guest, _, _ = await synced(running, "guest")
    async with owner, guest:
        await send_channel(owner, "pairing")
        await send_channel(guest, "pairing")
        first = (await receive_until(owner, "channel", channel="pairing"))[-1]
        assert first["pending"] == []

        tablet = running.pairing.create("Tablet")

        notice = (await receive_until(owner, "channel", channel="pairing"))[-1]
        (pending,) = notice["pending"]
        assert (pending["code"], pending["name"]) == (tablet.code, "Tablet")
        assert "secret" not in pending
        # A notice reaches every outbox at once: a guest's would come before this result.
        assert [m["type"] for m in await call(guest, 1, "notes", "notes.ping")] == ["result"]

        running.pairing.deny(tablet.code)
        notice = (await receive_until(owner, "channel", channel="pairing"))[-1]
        assert notice["pending"] == []


async def test_an_owner_hears_of_an_approval_or_a_denial_before_its_result(
    running: Running,
) -> None:
    add_hub_operations(running.hub, running.pairing)
    owner, _, _ = await synced(running)
    async with owner:
        await send_channel(owner, "pairing")
        await receive_until(owner, "channel", channel="pairing")
        tablet = running.pairing.create("Tablet")
        tv = running.pairing.create("TV")
        await receive_until(owner, "channel", pending=[_pending(tablet), _pending(tv)])

        seen = await call(
            owner, 1, "pairing", "pairing.approve", code=tablet.code, role="guest", name="Hall"
        )
        assert seen[-1]["result"]["name"] == "Hall"
        assert _notices(seen) == [[_pending(tv)]]
        seen = await call(owner, 2, "pairing", "pairing.deny", code=tv.code)
        assert seen[-1]["ok"]
        assert _notices(seen) == [[]]


def _notices(seen: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    return [m["pending"] for m in seen if m["type"] == "channel"]


async def test_an_owner_whose_session_ended_hears_no_more_of_pairing() -> None:
    channels = Channels()
    pairing = Pairing(time.time)
    add_hub_channels(channels, pairing)
    gone, staying = _outbox(), _outbox()
    gone_client, staying_client = _socket_client(gone), _socket_client(staying)
    for client in (gone_client, staying_client):
        channels.receive(client, ChannelMessage(channel="pairing"))
    await gone.take()
    await staying.take()

    channels.closed(gone_client)
    pairing.create("Tablet")
    gone.put("end")

    assert await gone.take() == ["end"]
    (notice,) = [json.loads(text) for text in await staying.take()]
    assert [p["name"] for p in notice["pending"]] == ["Tablet"]


def _pending(request: PairingRequest) -> dict[str, JsonValue]:
    return {
        "code": request.code,
        "name": request.name,
        "created_at": request.created_at,
        "expires_at": request.expires_at,
    }


# -- the outbox --


def _outbox() -> Outbox:
    return Outbox(limit=100, full=lambda: None)


def _socket_client(outbox: Outbox) -> SocketClient:
    return SocketClient(Client("c1", "phone", "owner", 0.0, None), outbox, None)


async def test_a_channel_message_sent_as_latest_replaces_its_unsent_predecessor() -> None:
    outbox = _outbox()
    client = _socket_client(outbox)
    client.send("spotify.spectrum", {"topic": "a", "n": 1}, latest="a")
    client.send("spotify.spectrum", {"topic": "b", "n": 1}, latest="b")
    client.send("spotify.spectrum", {"topic": "a", "n": 2}, latest="a")
    client.send("spotify.spectrum", {"n": 3})

    sent = [json.loads(text) for text in await outbox.take()]

    assert [(m.get("topic"), m["n"]) for m in sent] == [("b", 1), ("a", 2), (None, 3)]


async def test_one_latest_key_on_two_channels_keeps_both() -> None:
    outbox = _outbox()
    client = _socket_client(outbox)
    client.send("one", {"n": 1}, latest="k")
    client.send("two", {"n": 2}, latest="k")

    assert len(await outbox.take()) == 2


def test_a_message_may_not_set_the_hub_s_keys() -> None:
    client = _socket_client(_outbox())

    with pytest.raises(PluginContractError, match="channel"):
        client.send("tv", {"channel": "pairing"})
