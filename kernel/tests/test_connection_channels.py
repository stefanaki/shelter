"""A connection's channels (§4.5): `self.channel(name, handler)` handles
`<connection>.<name>` until the connection stops."""

from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
from live import NOTES, Running, call, receive_until, send_channel, serve, started, synced
from shelter_core import (
    Body,
    ChannelClient,
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    Plugin,
    PluginContractError,
    Settings,
)


class Greeter:
    """Greets a client with its role, its address and its hello, and echoes what it says."""

    def __init__(self, channel: str) -> None:
        self.channel = channel

    def opened(self, client: ChannelClient, hello: Body) -> None:
        greeting: Body = {"role": client.role, "address": client.address, "hello": hello}
        client.send(self.channel, greeting)

    def message(self, client: ChannelClient, msg: Body) -> None:
        client.send(self.channel, {"echo": msg})

    def closed(self, client: ChannelClient) -> None:
        pass


class OwnersOnly(Greeter):
    """Answers owners only."""

    def opened(self, client: ChannelClient, hello: Body) -> None:
        if client.role == "owner":
            super().opened(client, hello)


class WatcherSettings(Settings):
    pass


class Watcher(Connection[WatcherSettings]):
    def __init__(self, host: ConnectionHost[WatcherSettings]) -> None:
        super().__init__(host)
        self.greeter = Greeter("")
        self.greeter.channel = self.channel("watch", self.greeter)
        owners = OwnersOnly("")
        owners.channel = self.channel("owners", owners)

    async def start(self) -> None:
        pass


WATCHER = Plugin("watcher", "Watcher", Watcher)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncGenerator[Running]:
    async with serve(tmp_path, [NOTES, WATCHER]) as running:
        await running.kernel.supervisor.add("watcher", {})
        await started(running.kernel, "watcher")
        yield running


def watcher(home: Running) -> Watcher:
    return home.kernel.running("watcher", Watcher)


async def test_a_connection_talks_with_clients_on_its_channel(home: Running) -> None:
    assert watcher(home).greeter.channel == "watcher.watch"
    ws, _, _ = await synced(home)
    guest, _, _ = await synced(home, "guest")
    async with ws, guest:
        await send_channel(ws, "watcher.watch", n=1)
        greeting = (await receive_until(ws, "channel", channel="watcher.watch"))[-1]
        assert greeting["role"] == "owner"
        assert greeting["address"] == "127.0.0.1"
        assert greeting["hello"] == {"n": 1}
        await send_channel(ws, "watcher.watch", n=2)
        echo = (await receive_until(ws, "channel", channel="watcher.watch"))[-1]
        assert echo["echo"] == {"n": 2}

        await send_channel(guest, "watcher.watch")
        greeting = (await receive_until(guest, "channel", channel="watcher.watch"))[-1]
        assert greeting["role"] == "guest"


async def test_a_handler_may_refuse_guests(home: Running) -> None:
    owner, _, _ = await synced(home)
    guest, _, _ = await synced(home, "guest")
    async with owner, guest:
        await send_channel(owner, "watcher.owners")
        await receive_until(owner, "channel", channel="watcher.owners")

        await send_channel(guest, "watcher.owners")
        assert [m["type"] for m in await call(guest, 1, "notes", "notes.ping")] == ["result"]


async def test_a_stopped_connection_s_channel_is_gone_and_free_to_register_again(
    home: Running,
) -> None:
    stopped = watcher(home)
    await home.kernel.supervisor.set_enabled("watcher", False)
    await home.kernel.until_status("watcher", "stopped")

    ws, _, _ = await synced(home)
    async with ws:
        await send_channel(ws, "watcher.watch", n=1)
        seen = await call(ws, 1, "notes", "notes.ping")
        assert all(m["type"] != "channel" for m in seen)

        # The client opens it anew, with the handler of the new start.
        await home.kernel.supervisor.set_enabled("watcher", True)
        await started(home.kernel, "watcher")
        await send_channel(ws, "watcher.watch", n=2)
        greeting = (await receive_until(ws, "channel", channel="watcher.watch"))[-1]
        assert greeting["hello"] == {"n": 2}

    with pytest.raises(ConnectionUnavailable):
        stopped.channel("again", Greeter(""))


async def test_a_connection_registers_a_channel_once(home: Running) -> None:
    with pytest.raises(PluginContractError, match=r"watcher\.watch"):
        watcher(home).channel("watch", Greeter(""))


async def test_a_channel_needs_a_name(home: Running) -> None:
    with pytest.raises(PluginContractError):
        watcher(home).channel("", Greeter(""))
