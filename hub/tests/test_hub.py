"""The assembled hub: connections run while the app runs, and state outlives a restart."""

import asyncio
import socket
from pathlib import Path

import httpx
import pytest
import uvicorn
from shelter.app import create_app
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter_core import Connection, EntityType, Plugin, Settings


class Note(EntityType):
    text: str


class NoteSettings(Settings):
    text: str = ""


class Notes(Connection[NoteSettings]):
    async def start(self) -> None:
        note = self.entities.add("note", Note, "Note")
        if self.settings.text:
            note.set(Note(text=self.settings.text))


NOTES = Plugin("notes", "Notes", Notes, types=[Note], single=True)


class Fetched(Connection[NoteSettings]):
    async def start(self) -> None:
        async with asyncio.timeout(5):
            response = await self.http.get("http://service.test/note")
        self.entities.add("note", Note, "Note").set(Note(text=response.text))


FETCHED = Plugin("notes", "Notes", Fetched, types=[Note], single=True)


async def running(hub: Hub) -> None:
    async with asyncio.timeout(5):
        while (await hub.connections.get("notes")).status != "running":  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def test_a_single_plugin_runs_and_its_state_outlives_a_restart(tmp_path: Path) -> None:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    first = Hub(config=Config(plugins={"notes": {"text": "milk"}}), paths=paths, plugins=[NOTES])
    app = create_app(first)
    async with app.router.lifespan_context(app):
        await running(first)
        assert first.state.get("notes.note") is not None

    again = Hub(config=Config(), paths=paths, plugins=[NOTES])
    app = create_app(again)
    async with app.router.lifespan_context(app):
        await running(again)
        kept = again.state.get("notes.note")

    assert kept is not None
    assert (kept.value, kept.status) == (Note(text="milk"), "restored")


async def test_plugins_reach_http_services_through_the_given_transport(tmp_path: Path) -> None:
    def service(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=f"from {request.url.host}")

    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(
        config=Config(),
        paths=paths,
        plugins=[FETCHED],
        transport=httpx.MockTransport(service),
    )
    async with hub.running():
        await running(hub)
        fetched = hub.state.get("notes.note")

    assert fetched is not None
    assert fetched.value == Note(text="from service.test")


async def test_a_failed_background_task_stops_the_server(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[NOTES])
    broken = asyncio.Event()

    async def fails() -> None:
        await broken.wait()
        raise RuntimeError("a bug")

    # No I/O edge makes a kernel task fail: its own errors are caught. This stands for a bug.
    monkeypatch.setattr(hub.sessions, "run", fails)
    failures: list[str] = []

    def failed() -> None:
        failures.append("failed")
        server.should_exit = True

    server = uvicorn.Server(uvicorn.Config(create_app(hub, on_failure=failed), log_config=None))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        async with asyncio.TaskGroup() as tasks:
            serving = tasks.create_task(server.serve(sockets=[sock]))
            async with asyncio.timeout(5):
                while not server.started:  # noqa: ASYNC110
                    await asyncio.sleep(0.01)
            broken.set()
            async with asyncio.timeout(5):
                await serving

    assert failures == ["failed"]
    assert not paths.admin_socket.exists()
