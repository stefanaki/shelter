"""A hub served on a real socket, and a client's side of the wire protocol, for tests."""

import asyncio
import contextlib
import json
import socket
import time
from collections.abc import AsyncGenerator, Callable, Sequence
from pathlib import Path
from typing import Any

import httpx
import pytest
import uvicorn
from shelter.agent import LLM
from shelter.app import create_app
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter.uis import UiLocator, find_ui
from shelter.wire import WireMessage
from shelter_core import Connection, EntityType, Plugin, Ref, Settings, action
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed

WAIT = 5.0


class Note(EntityType):
    text: str


class NoteSettings(Settings):
    pass


class Notes(Connection[NoteSettings]):
    async def start(self) -> None:
        shopping = self.entities.add(
            "shopping", Note, "Shopping", guests=True, ranges={"length": (0, 100)}
        )
        shopping.set(Note(text="milk"))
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


@contextlib.asynccontextmanager
async def serve(
    tmp_path: Path,
    plugins: Sequence[Plugin],
    config: Config | None = None,
    *,
    locate_ui: UiLocator = find_ui,
    clock: Callable[[], float] = time.time,
    transport: httpx.AsyncBaseTransport | None = None,
    llm: LLM | None = None,
) -> AsyncGenerator[Running]:
    """A hub with `plugins` and a `notes` connection, served until the block exits."""
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(
        config=config or Config(),
        paths=paths,
        plugins=plugins,
        locate_ui=locate_ui,
        clock=clock,
        transport=transport,
        llm=llm,
    )
    server = uvicorn.Server(uvicorn.Config(create_app(hub), log_config=None))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        serving = asyncio.create_task(server.serve(sockets=[sock]))
        async with asyncio.timeout(WAIT):
            while not server.started:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        await hub.connections.add("notes", {})
        await started(hub, "notes")
        try:
            yield Running(hub, sock.getsockname()[1])
        finally:
            server.should_exit = True
            await serving


async def started(hub: Hub, connection: str) -> None:
    async with asyncio.timeout(WAIT):
        while hub.state.get(f"{connection}.diary") is None:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
        while (await hub.connections.get(connection)).status != "running":  # noqa: ASYNC110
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
    ws: ClientConnection, call_id: int | str, op: str, /, **args: object
) -> list[dict[str, Any]]:
    await ws.send(json.dumps({"type": "call", "id": call_id, "op": op, "args": args}))
    return await receive_until(ws, "result", id=call_id)


async def result(ws: ClientConnection, call_id: int | str, op: str, /, **args: object) -> Any:
    """The result of a call that must succeed."""
    answer = (await call(ws, call_id, op, **args))[-1]
    assert answer["ok"], answer["error"]
    return answer["result"]


def texts(entities: list[dict[str, Any]]) -> dict[str, str]:
    return {e["id"]: e["state"]["value"]["text"] for e in entities}


async def send_channel(ws: ClientConnection, channel: str, **body: object) -> None:
    await ws.send(json.dumps({"type": "channel", "channel": channel, **body}))


async def closed_with(ws: ClientConnection) -> int:
    """Read until the hub closes the socket; the close code it sent."""
    with pytest.raises(ConnectionClosed) as closed:
        while True:
            await receive(ws)
    assert closed.value.rcvd is not None
    return closed.value.rcvd.code
