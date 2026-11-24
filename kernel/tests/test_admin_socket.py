"""The admin socket serves the operation entry point as an owner; the CLI manages pairings
and clients of a running hub through it."""

import asyncio
import socket
import stat
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from assembled import admin_client, app_of, make_hub, serve_hub
from fastapi import FastAPI
from hub_http import HUB
from live import closed_with, receive, receive_until, send_channel
from shelter.admin_socket import claim
from shelter.cli import main
from shelter.config import Paths
from shelter.hub import Hub
from shelter_core import ShelterError


class Running:
    def __init__(self, hub: Hub, http: httpx.AsyncClient) -> None:
        self.hub = hub
        self.http = http


def use_paths(monkeypatch: pytest.MonkeyPatch, paths: Paths) -> None:
    """The CLI finds the hub at `paths`."""
    monkeypatch.setenv("SHELTER_CONFIG_DIR", str(paths.config_dir))
    monkeypatch.setenv("SHELTER_DATA_DIR", str(paths.data_dir))
    monkeypatch.setenv("SHELTER_RUNTIME_DIR", str(paths.runtime_dir))


@pytest.fixture
def paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Paths:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    use_paths(monkeypatch, paths)
    return paths


def app_for(paths: Paths) -> tuple[Hub, FastAPI]:
    hub = make_hub(paths)
    return hub, app_of(hub)


@pytest.fixture
async def running(paths: Paths) -> AsyncIterator[Running]:
    hub, app = app_for(paths)
    transport = httpx.ASGITransport(app)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=transport, base_url=HUB) as http,
    ):
        yield Running(hub, http)


async def shelter(*args: str) -> int:
    """Runs the CLI the way a person does; it blocks, so not on the hub's loop."""
    try:
        await asyncio.to_thread(main, list(args))
    except SystemExit as exit:
        return exit.code if isinstance(exit.code, int) else 1
    return 0


async def pair(running: Running, name: str) -> dict[str, Any]:
    response = await running.http.post("/api/pair", json={"name": name})
    assert response.status_code == 200
    return response.json()


async def check(running: Running, started: dict[str, Any]) -> dict[str, Any]:
    body = {"request_id": started["request_id"], "secret": started["secret"], "want_token": True}
    return (await running.http.post("/api/pair/check", json=body)).json()


async def test_an_owner_approves_a_pairing_and_revokes_the_client(
    running: Running, capsys: pytest.CaptureFixture[str]
) -> None:
    started = await pair(running, "Phone")

    assert await shelter("clients", "pending") == 0
    assert f"{started['code']}  Phone" in capsys.readouterr().out

    assert await shelter("clients", "approve", started["code"], "--role", "guest") == 0
    assert "Approved Phone as guest" in capsys.readouterr().out
    checked = await check(running, started)
    assert checked["status"] == "approved"
    client = checked["client"]["id"]

    assert await shelter("clients", "list") == 0
    assert f"{client}  guest  Phone" in capsys.readouterr().out

    assert await shelter("clients", "revoke", client) == 0
    assert await running.hub.clients.authenticate(checked["token"]) is None
    assert await shelter("clients", "list") == 0
    assert "No paired clients" in capsys.readouterr().out


async def test_a_denied_pairing_is_refused(
    running: Running, capsys: pytest.CaptureFixture[str]
) -> None:
    started = await pair(running, "Stranger")

    assert await shelter("clients", "deny", started["code"]) == 0

    assert (await check(running, started))["status"] == "denied"
    assert await shelter("clients", "pending") == 0
    assert "No pairing requests" in capsys.readouterr().out


async def test_an_unknown_code_or_client_is_an_error(
    running: Running, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await shelter("clients", "approve", "000000") == 1
    assert "no pending pairing request with code 000000" in capsys.readouterr().err

    assert await shelter("clients", "revoke", "nobody") == 1
    assert "no client nobody" in capsys.readouterr().err


async def test_the_cli_says_when_the_hub_is_not_running(
    paths: Paths, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await shelter("clients", "list") == 1
    assert f"cannot reach the hub at {paths.admin_socket}" in capsys.readouterr().err


async def test_the_admin_socket_is_private_and_removed_on_shutdown(paths: Paths) -> None:
    _, app = app_for(paths)
    async with app.router.lifespan_context(app):
        assert stat.S_IMODE(paths.admin_socket.stat().st_mode) == 0o600
        assert stat.S_IMODE(paths.runtime_dir.stat().st_mode) == 0o700

    assert not paths.admin_socket.exists()


async def test_a_second_hub_is_refused(running: Running, paths: Paths) -> None:
    _, second = app_for(paths)

    with pytest.raises(ShelterError, match="another hub"):
        async with second.router.lifespan_context(second):
            pass
    assert await shelter("clients", "list") == 0


async def test_a_second_hub_is_refused_while_the_first_starts(paths: Paths) -> None:
    _, second = app_for(paths)

    # The first hub holds its claim before it opens the database.
    with claim(paths):
        with pytest.raises(ShelterError, match="another hub"):
            async with second.router.lifespan_context(second):
                pass
        assert paths.admin_socket.exists()


async def test_a_hub_on_other_data_is_refused_the_same_socket(
    running: Running, paths: Paths, tmp_path: Path
) -> None:
    other = Paths(paths.config_dir, tmp_path / "other", paths.runtime_dir)
    _, second = app_for(other)

    with pytest.raises(ShelterError, match="another hub"):
        async with second.router.lifespan_context(second):
            pass
    assert await shelter("clients", "list") == 0


async def test_one_directory_may_hold_data_and_socket(tmp_path: Path) -> None:
    _, app = app_for(Paths(tmp_path / "config", tmp_path / "data", tmp_path / "data"))

    async with app.router.lifespan_context(app):
        assert (tmp_path / "data" / "admin.sock").exists()


async def test_a_stale_socket_is_replaced(paths: Paths) -> None:
    paths.runtime_dir.mkdir(mode=0o700)
    # A hub that crashed leaves its socket file with nobody listening.
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as stale:
        stale.bind(str(paths.admin_socket))

    _, app = app_for(paths)
    async with app.router.lifespan_context(app):
        assert await shelter("clients", "list") == 0


async def test_the_socket_runs_any_operation_as_an_owner(running: Running) -> None:
    async with admin_client(running.hub.paths) as admin:
        response = await admin.post(
            "/call",
            json={"type": "call", "id": 1, "target": "connections", "op": "connections.list"},
        )

    assert response.status_code == 200
    assert response.json() == {"type": "result", "id": 1, "ok": True, "result": [], "error": None}


async def test_the_first_device_approved_without_a_role_is_an_owner(
    running: Running, capsys: pytest.CaptureFixture[str]
) -> None:
    assert not running.hub.clients.owners_exist()
    started = await pair(running, "Laptop")

    assert await shelter("clients", "approve", started["code"]) == 0

    assert "Approved Laptop as owner" in capsys.readouterr().out
    checked = await check(running, started)
    assert checked["client"]["role"] == "owner"
    (client,) = running.hub.clients.list()
    assert client.role == "owner"
    assert running.hub.clients.owners_exist()


async def test_a_refused_call_on_the_socket_gives_its_error(running: Running) -> None:
    async with admin_client(running.hub.paths) as admin:
        response = await admin.post(
            "/call",
            json={"type": "call", "id": 1, "target": "clients", "op": "clients.revoke"},
        )

    answer = response.json()
    assert answer["ok"] is False
    assert answer["error"]["code"] == "invalid_arguments"


async def test_revoking_over_the_admin_socket_closes_the_client_s_sockets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with serve_hub(tmp_path) as served:
        use_paths(monkeypatch, served.hub.paths)
        async with await served.connect() as ws:
            assert (await receive(ws))["type"] == "hello"
            (client,) = served.hub.clients.list()

            assert await shelter("clients", "revoke", client.id) == 0

            assert await closed_with(ws) == 4401


async def test_a_pairing_approved_on_the_socket_reaches_owners_on_the_pairing_channel(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with serve_hub(tmp_path) as served:
        use_paths(monkeypatch, served.hub.paths)
        async with await served.connect() as ws:
            await send_channel(ws, "pairing")
            assert (await receive_until(ws, "channel", channel="pairing"))[-1]["pending"] == []
            tablet = served.hub.pairing.create("Tablet")
            await receive_until(ws, "channel", channel="pairing")

            assert await shelter("clients", "approve", tablet.code) == 0

            notice = await receive_until(ws, "channel", channel="pairing")
            assert notice[-1]["pending"] == []
