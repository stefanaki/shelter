"""`shelter serve` as a person runs it: a real process on an empty config."""

import os
import signal
import subprocess
import sys
import time
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx

START_WAIT = 20.0

# A hub process with one inline plugin, as `shelter serve` runs the installed ones.
INLINE = """
from shelter.cli import main
from shelter_core import Connection, Entity, Plugin, Settings, State


class NoteState(State):
    text: str


class Note(Entity[NoteState], package="notes"):
    def __init__(self) -> None:
        super().__init__("note", name="Note")
        self.state = NoteState(text="milk")


class NoteSettings(Settings):
    pass


class Notes(Connection[NoteSettings]):
    async def start(self) -> None:
        self.add(Note())


main(
    ["serve", "--host", "127.0.0.1", "--port", "0"],
    plugins=lambda: [Plugin("notes", "Notes", Notes, types=[Note])],
)
"""

CLI = [sys.executable, "-m", "shelter"]


def environment(tmp_path: Path) -> dict[str, str]:
    return os.environ | {
        "SHELTER_CONFIG_DIR": str(tmp_path / "config"),
        "SHELTER_DATA_DIR": str(tmp_path / "data"),
        "SHELTER_RUNTIME_DIR": str(tmp_path / "run"),
        "SHELTER_PROCESSES": "off",
    }


@contextmanager
def hub_process(argv: list[str], env: dict[str, str]) -> Generator[list[str]]:
    """A hub process that answers on its admin socket until the block exits. Then it is
    stopped as Ctrl-C stops it and must exit cleanly; the yielded list gets its output."""
    output: list[str] = []
    hub = subprocess.Popen(
        argv, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    )
    try:
        deadline = time.monotonic() + START_WAIT
        listed = subprocess.run([*CLI, "clients", "list"], env=env, capture_output=True, text=True)
        while listed.returncode != 0 and hub.poll() is None and time.monotonic() < deadline:
            time.sleep(0.1)
            listed = subprocess.run(
                [*CLI, "clients", "list"], env=env, capture_output=True, text=True
            )
        assert listed.returncode == 0, listed.stderr
        assert "No paired clients" in listed.stdout
        yield output
    finally:
        hub.send_signal(signal.SIGINT)
        try:
            out, _ = hub.communicate(timeout=START_WAIT)
        except subprocess.TimeoutExpired:
            hub.kill()
            raise
        output.append(out)
    assert hub.returncode == 0, out


def admin_call(tmp_path: Path, op: str, args: dict[str, Any] | None = None) -> Any:
    transport = httpx.HTTPTransport(uds=str(tmp_path / "run" / "admin.sock"))
    body = {"type": "call", "id": 1, "target": op.partition(".")[0], "op": op, "args": args or {}}
    with httpx.Client(transport=transport, base_url="http://hub", timeout=START_WAIT) as admin:
        answer = admin.post("/call", json=body).json()
    assert answer["ok"], answer["error"]
    return answer["result"]


def test_serve_starts_on_an_empty_config_and_stops_cleanly(tmp_path: Path) -> None:
    serve = [*CLI, "serve", "--host", "127.0.0.1", "--port", "0"]
    with hub_process(serve, environment(tmp_path)) as output:
        pass

    assert "no owner paired yet" in output[0]
    assert (tmp_path / "data" / "shelter.db").exists()
    assert not (tmp_path / "run" / "admin.sock").exists()


def test_serve_runs_an_inline_plugin(tmp_path: Path) -> None:
    with hub_process([sys.executable, "-c", INLINE], environment(tmp_path)):
        admin_call(tmp_path, "connections.add", {"plugin": "notes", "settings": {}})
        deadline = time.monotonic() + START_WAIT
        (listed,) = admin_call(tmp_path, "connections.list")
        while listed["status"] != "running" and time.monotonic() < deadline:
            time.sleep(0.05)
            (listed,) = admin_call(tmp_path, "connections.list")

    assert (listed["plugin"], listed["status"]) == ("notes", "running")
