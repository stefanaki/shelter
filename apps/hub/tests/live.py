import asyncio
import json
import socket
import time
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from shelter.app import server_config
from shelter.auth import Pairing
from shelter.channels import add_hub_channels
from shelter.http import Auth, ws_router
from shelter.sessions import Sessions, View
from shelter.uis import UiLocator
from shelter.wire import HUB_MESSAGES
from shelter_core import (
    Connection,
    Entity,
    Event,
    Locale,
    Plugin,
    Role,
    Settings,
    State,
    action,
)
from supervision import SupervisedHub, supervising
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed
from websockets.typing import Origin

WAIT = 5.0


class NoteState(State):
    text: str


class Pressed(Event, package="notes"):
    times: int


class Released(Event, package="notes"):
    pass


class Note(Entity[NoteState], package="notes", events=[Pressed, Released]):
    def __init__(self, local_id: str, text: str, *, guests: bool = False) -> None:
        super().__init__(local_id, name=local_id.title(), guests=guests)
        self.state = NoteState(text=text)

    @action("Write a note.", guests=True)
    async def write(self, text: str) -> str:
        self.update(text=text)
        return text

    @action("Write a note many times at once.")
    async def burst(self, times: int) -> None:
        for n in range(times):
            self.update(text=str(n))

    @action("Press a note.", guests=True)
    async def press(self, times: int = 1) -> None:
        self.emit(Pressed(times=times))


class NotesSettings(Settings):
    problem: str | None = None


class Notes(Connection[NotesSettings]):
    # What `complain` said is wrong, while it runs.
    complaint: str | None = None

    async def start(self) -> None:
        self.add(Note("shopping", "milk", guests=True))
        self.add(Note("diary", "secret"))

    async def health(self) -> str | None:
        return self.complaint or self.settings.problem

    @action("Say what is wrong.")
    async def complain(self, problem: str | None) -> None:
        self.complaint = problem

    @action("Add a note.")
    async def add_note(self, local_id: str) -> None:
        self.add(Note(local_id, "", guests=True))

    @action("Do nothing.", guests=True)
    async def ping(self) -> None:
        pass


NOTES = Plugin("notes", "Notes", Notes, types=[Note])


@dataclass(frozen=True, slots=True)
class Running:
    hub: SupervisedHub
    sessions: Sessions
    pairing: Pairing
    port: int

    @property
    def url(self) -> str:
        return f"ws://127.0.0.1:{self.port}/api/ws"

    async def token(self, role: Role = "owner") -> str:
        _, token = await self.hub.clients.create(f"{role} phone", role)
        return token

    async def connect(
        self,
        token: str | None,
        *,
        origin: str | None = None,
        forwarded: Mapping[str, str] | None = None,
    ) -> ClientConnection:
        """`forwarded` are the headers a proxy on this machine would add."""
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        headers |= forwarded or {}
        return await connect(
            self.url,
            additional_headers=headers,
            origin=None if origin is None else Origin(origin),
        )


@asynccontextmanager
async def serve(
    tmp_path: Path,
    plugins: Sequence[Plugin] = (NOTES,),
    *,
    locate_ui: UiLocator | None = None,
    locale: Locale = "en",
    transport: httpx.AsyncBaseTransport | None = None,
    health_every: float = 30.0,
) -> AsyncGenerator[Running]:
    """Sessions with a running `notes` connection, served until the block exits. The
    connections' HTTP goes to `transport`."""
    async with supervising(
        tmp_path, plugins, locate_ui=locate_ui, transport=transport, health_every=health_every
    ) as hub:
        sessions = assemble(hub, plugins, locale=locale)
        pairing = Pairing(time.time)
        add_hub_channels(hub.channels, pairing)
        auth = Auth(hub.clients, public_url=None)
        app = FastAPI()
        app.include_router(ws_router(sessions, hub.clients, auth))
        server = uvicorn.Server(server_config(app, host="127.0.0.1", port=0, log_config=None))
        async with sessions.running():
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                # A plain task: a fixture's setup and teardown run in different tasks, so no
                # TaskGroup can span them.
                serving = asyncio.create_task(server.serve(sockets=[sock]))
                try:
                    async with asyncio.timeout(WAIT):
                        while not server.started:  # noqa: ASYNC110
                            await asyncio.sleep(0.01)
                    await hub.supervisor.add("notes", {})
                    await started(hub, "notes")
                    yield Running(hub, sessions, pairing, sock.getsockname()[1])
                finally:
                    server.should_exit = True
                    await serving


def assemble(
    hub: SupervisedHub,
    plugins: Sequence[Plugin] = (NOTES,),
    *,
    locale: Locale = "en",
) -> Sessions:
    view = View(
        plugins=plugins,
        supervisor=hub.supervisor,
        registry=hub.registry,
        uis=hub.uis,
    )
    return Sessions(
        view=view,
        supervisor=hub.supervisor,
        operations=hub.operations,
        channels=hub.channels,
        registry=hub.registry,
        clients=hub.clients,
        version="0.1.0",
        locale=locale,
    )


async def started(hub: SupervisedHub, connection: str) -> None:
    await hub.until_status(connection, "running")


async def receive(ws: ClientConnection) -> dict[str, Any]:
    async with asyncio.timeout(WAIT):
        message = json.loads(await ws.recv())
    # Every message the hub sends is a wire model.
    HUB_MESSAGES.validate_python(message)
    return message


async def receive_until(ws: ClientConnection, kind: str, **match: object) -> list[dict[str, Any]]:
    """Messages up to and including the first `kind` one whose fields equal `match`."""
    seen: list[dict[str, Any]] = []
    while True:
        message = await receive(ws)
        seen.append(message)
        if message["type"] == kind and all(message.get(k) == v for k, v in match.items()):
            return seen


async def synced(
    running: Running, role: Role = "owner"
) -> tuple[ClientConnection, dict[str, Any], dict[str, dict[str, Any]]]:
    """A socket past its hello and sync, the sync, and the states that follow it by entity
    id."""
    ws = await running.connect(await running.token(role))
    hello = await receive(ws)
    assert hello["type"] == "hello"
    assert hello["client"]["role"] == role
    sync = await receive(ws)
    assert sync["type"] == "sync"
    states = {state["id"]: state for state in [await receive(ws) for _ in sync["entities"]]}
    assert all(state["type"] == "state" for state in states.values())
    return ws, sync, states


async def call(
    ws: ClientConnection, call_id: int | str, target: str, op: str, /, **args: object
) -> list[dict[str, Any]]:
    message = {"type": "call", "id": call_id, "target": target, "op": op, "args": args}
    await ws.send(json.dumps(message))
    return await receive_until(ws, "result", id=call_id)


async def send_channel(ws: ClientConnection, channel: str, **body: object) -> None:
    await ws.send(json.dumps({"type": "channel", "channel": channel, **body}))


def texts(states: Mapping[str, dict[str, Any]]) -> dict[str, str]:
    return {entity: state["value"]["text"] for entity, state in states.items()}


async def closed_with(ws: ClientConnection) -> int:
    """Read until the hub closes the socket; the close code it sent."""
    with pytest.raises(ConnectionClosed) as closed:
        while True:
            await receive(ws)
    assert closed.value.rcvd is not None
    return closed.value.rcvd.code
