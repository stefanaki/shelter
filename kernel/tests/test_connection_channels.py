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
    """Greets an owner with its address and hello, and echoes what it says. A guest gets
    nothing: this channel is for owners."""

    def __init__(self, channel: str) -> None:
        self.channel = channel

    def opened(self, client: ChannelClient, hello: Body) -> None:
        if client.role == "owner":
            client.send(self.channel, {"address": client.address, "hello": hello})

    def message(self, client: ChannelClient, msg: Body) -> None:
        if client.role == "owner":
            client.send(self.channel, {"echo": msg})

    def closed(self, client: ChannelClient) -> None:
        pass


class WatcherSettings(Settings):
    pass


class Watcher(Connection[WatcherSettings]):
    def __init__(self, host: ConnectionHost[WatcherSettings]) -> None:
        super().__init__(host)
        self.greeter = Greeter("")
        self.greeter.channel = self.channel("watch", self.greeter)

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
        assert greeting["address"] == "127.0.0.1"
        assert greeting["hello"] == {"n": 1}
        await send_channel(ws, "watcher.watch", n=2)
        echo = (await receive_until(ws, "channel", channel="watcher.watch"))[-1]
        assert echo["echo"] == {"n": 2}

        # The handler refuses guests: the guest gets only the call's result.
        await send_channel(guest, "watcher.watch", n=1)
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
