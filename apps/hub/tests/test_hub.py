"""The assembled hub: connections run while the app runs, and state outlives a restart."""

import asyncio
import socket
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
import uvicorn
from assembled import app_of, hub_paths, make_hub
from shelter.hub import Hub
from shelter_core import Connection, Entity, Plugin, Settings, State
from supervision import until

WAIT = 5.0


class NoteState(State):
    text: str


class Note(Entity[NoteState], package="notes"):
    def __init__(self, text: str | None) -> None:
        super().__init__("note", name="Note")
        if text is not None:
            self.state = NoteState(text=text)


class NoteSettings(Settings):
    text: str = ""


class Notes(Connection[NoteSettings]):
    async def start(self) -> None:
        self.add(Note(self.settings.text))


NOTES = Plugin("notes", "Notes", Notes, types=[Note])


class Quiet(Connection[NoteSettings]):
    """Adds its note without a state of its own."""

    async def start(self) -> None:
        self.add(Note(None))


QUIET = Plugin("notes", "Notes", Quiet, types=[Note])


class Fetched(Connection[NoteSettings]):
    async def start(self) -> None:
        async with asyncio.timeout(WAIT):
            response = await self.http.get("http://service.test/note")
        self.add(Note(response.text))


FETCHED = Plugin("notes", "Notes", Fetched, types=[Note])


async def started(hub: Hub, connection: str) -> None:
    async def running() -> bool:
        return (await hub.supervisor.get(connection)).status == "running"

    await until(running)


@asynccontextmanager
async def lifespan(hub: Hub) -> AsyncGenerator[None]:
    app = app_of(hub)
    async with app.router.lifespan_context(app):
        yield


async def test_a_connection_runs_and_its_state_outlives_a_restart(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    first = make_hub(paths, [NOTES])
    async with lifespan(first):
        await first.supervisor.add("notes", {"text": "milk"}, connection="notes")
        await started(first, "notes")
        found = first.registry.state("notes.note")
        assert found is not None
        assert found.value == NoteState(text="milk")

    again = make_hub(paths, [QUIET])
    async with lifespan(again):
        await started(again, "notes")
        kept = again.registry.state("notes.note")

    assert kept is not None
    assert (kept.value, kept.status) == (NoteState(text="milk"), "restored")


async def test_plugins_reach_http_services_through_the_given_transport(tmp_path: Path) -> None:
    def service(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=f"from {request.url.host}")

    hub = make_hub(hub_paths(tmp_path), [FETCHED], transport=httpx.MockTransport(service))
    async with hub.running():
        await hub.supervisor.add("notes", {}, connection="notes")
        await started(hub, "notes")
        fetched = hub.registry.state("notes.note")

    assert fetched is not None
    assert fetched.value == NoteState(text="from service.test")


async def test_a_failed_background_task_stops_the_server(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = hub_paths(tmp_path)
    hub = make_hub(paths, [NOTES])
    broken = asyncio.Event()

    @asynccontextmanager
    async def failing() -> AsyncGenerator[None]:
        async def run() -> None:
            await broken.wait()
            raise RuntimeError("a bug")

        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(run())
            yield

    # No I/O edge makes a kernel task fail: its own errors are caught. This stands for a bug.
    monkeypatch.setattr(hub.sessions, "running", failing)
    failures: list[str] = []

    def failed() -> None:
        failures.append("failed")
        server.should_exit = True

    server = uvicorn.Server(uvicorn.Config(app_of(hub, on_failure=failed), log_config=None))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        async with asyncio.TaskGroup() as tasks:
            serving = tasks.create_task(server.serve(sockets=[sock]))
            async with asyncio.timeout(WAIT):
                while not server.started:  # noqa: ASYNC110
                    await asyncio.sleep(0.01)
            broken.set()
            async with asyncio.timeout(WAIT):
                await serving

    assert failures == ["failed"]
    assert not paths.admin_socket.exists()
