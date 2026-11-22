"""Admin operations over a real socket: connections, clients and pairing (§5.4, D12)."""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

import httpx
import pytest
from live import (
    NOTES,
    Running,
    call,
    closed_with,
    receive_until,
    result,
    send_channel,
    serve,
    synced,
    texts,
)
from shelter import admin_ops
from shelter.admin_ops import public_settings
from shelter.forms import form_of
from shelter_core import Connection, Plugin, Secret, Settings


class LockSettings(Settings):
    user: str
    password: Secret[str]


class Locks(Connection[LockSettings]):
    async def start(self) -> None:
        pass


async def doors() -> Mapping[str, Sequence[tuple[str, str]]]:
    return {"user": [("front", "Front door (ground floor)")], "missing": [("x", "x")]}


async def broken() -> Mapping[str, Sequence[tuple[str, str]]]:
    raise OSError("no /dev here")


async def slow() -> Mapping[str, Sequence[tuple[str, str]]]:
    await asyncio.sleep(10)
    return {"user": [("front", "Front door")]}


LOCKS = Plugin("locks", "Locks", Locks, suggestions=doors)


@pytest.fixture
async def running(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES, LOCKS]) as running:
        yield running


async def test_an_owner_sees_the_installed_plugins_and_their_forms(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        plugins = {p["id"]: p for p in await result(ws, 1, "connections.plugins")}

        assert set(plugins) == {"notes", "locks"}
        locks = plugins["locks"]
        assert (locks["name"], locks["single"]) == ("Locks", False)
        assert set(locks["settings"]["properties"]) == {"user", "password"}
        assert locks["settings"]["properties"]["password"]["writeOnly"] is True
        assert locks["settings"]["properties"]["user"]["suggestions"] == [
            {"value": "front", "label": "Front door (ground floor)"}
        ]
        for plugin in (NOTES, LOCKS):
            assert plugins[plugin.id]["form"] == form_of(plugin.settings).model_dump(mode="json")
        user, password = locks["form"]["root"]["fields"]
        assert (user["name"], user["node"]["kind"]) == ("user", "text")
        assert (password["name"], password["node"]["kind"]) == ("password", "secret")


@pytest.mark.parametrize("found", [broken, slow])
async def test_a_failing_or_slow_suggestion_leaves_the_form_without_it(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    found: Callable[[], Awaitable[Mapping[str, Sequence[tuple[str, str]]]]],
) -> None:
    monkeypatch.setattr(admin_ops, "_SUGGESTIONS_TIMEOUT", 0.05)
    unlucky = Plugin("unlucky", "Unlucky", Locks, suggestions=found)
    async with serve(tmp_path, [NOTES, unlucky]) as running:
        ws, _ = await synced(running)
        async with ws:
            plugins = {p["id"]: p for p in await result(ws, 1, "connections.plugins")}
            plugin = plugins["unlucky"]
            assert "suggestions" not in plugin["settings"]["properties"]["user"]


async def test_an_owner_adds_changes_and_removes_a_connection(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        added = await result(
            ws, 1, "connections.add", plugin="locks", settings={"user": "ann", "password": "pw"}
        )
        assert (added["id"], added["plugin"], added["enabled"], added["single"]) == (
            "locks",
            "locks",
            True,
            False,
        )
        assert added["settings"] == {"values": {"user": "ann"}, "secrets_set": ["password"]}
        await receive_until(ws, "connection", id="locks")

        # The form leaves the password out: it keeps its stored value.
        changed = await result(ws, 2, "connections.change", id="locks", settings={"user": "bob"})
        assert changed["settings"] == {"values": {"user": "bob"}, "secrets_set": ["password"]}

        stopped = await result(ws, 3, "connections.set_enabled", id="locks", enabled=False)
        assert (stopped["enabled"], stopped["status"]) == (False, "stopped")
        assert stopped["health"]["level"] == "error"

        listed = await result(ws, 4, "connections.list")
        assert [c["id"] for c in listed] == ["notes", "locks"]
        assert await result(ws, 5, "connections.get", id="locks") == listed[1]

        assert await result(ws, 6, "connections.remove", id="locks") is None
        await receive_until(ws, "connection", id="locks", connection=None)
        missing = (await call(ws, 7, "connections.get", id="locks"))[-1]
        assert missing["error"]["code"] == "not_found"


async def test_a_refused_change_answers_with_its_error_code(running: Running) -> None:
    ws, _ = await synced(running)
    async with ws:
        bad = (await call(ws, 1, "connections.add", plugin="locks", settings={"user": "ann"}))[-1]
        assert bad["error"]["code"] == "invalid_arguments"
        assert "password" in bad["error"]["message"]


async def test_an_owner_lists_and_revokes_clients(running: Running) -> None:
    owner, _ = await synced(running)
    guest, _ = await synced(running, "guest")
    async with owner:
        listed = await result(owner, 1, "clients.list")
        assert [(c["name"], c["role"]) for c in listed] == [
            ("owner phone", "owner"),
            ("guest phone", "guest"),
        ]

        assert await result(owner, 2, "clients.revoke", id=listed[1]["id"]) is None

        assert await closed_with(guest) == 4401
        unknown = (await call(owner, 3, "clients.revoke", id=listed[1]["id"]))[-1]
        assert unknown["error"]["code"] == "not_found"


async def test_an_owner_approves_and_denies_pairing_requests(running: Running) -> None:
    owner, _ = await synced(running)
    async with owner, httpx.AsyncClient(base_url=running.base) as http:
        await send_channel(owner, "pairing")
        await receive_until(owner, "channel", channel="pairing")
        tablet = (await http.post("/api/pair", json={"name": "Tablet"})).json()
        tv = (await http.post("/api/pair", json={"name": "TV"})).json()

        pending = await result(owner, 1, "pairing.pending")
        assert [p["name"] for p in pending] == ["Tablet", "TV"]

        # The notice reaches owners as the request changes, before the call's result.
        seen = await call(
            owner, 2, "pairing.approve", code=tablet["code"], role="guest", name="Hall tablet"
        )
        assert seen[-1]["result"]["name"] == "Hall tablet"
        assert notices(seen) == [[pending[1]]]
        seen = await call(owner, 3, "pairing.deny", code=tv["code"])
        assert notices(seen) == [[]]

        check = {"request_id": tablet["request_id"], "secret": tablet["secret"]}
        checked = (await http.post("/api/pair/check", json=check)).json()
        assert (checked["status"], checked["client"]["role"]) == ("approved", "guest")
        gone = (await call(owner, 4, "pairing.deny", code=tv["code"]))[-1]
        assert gone["error"]["code"] == "not_found"


def notices(seen: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    return [m["pending"] for m in seen if m["type"] == "channel"]


@pytest.mark.parametrize(
    ("op", "args"),
    [
        ("connections.list", {}),
        ("connections.remove", {"id": "notes"}),
        ("connections.set_guests", {"entity": "notes.diary", "guests": True}),
        ("clients.list", {}),
        ("pairing.pending", {}),
    ],
)
async def test_a_guest_may_not_call_an_admin_operation(
    running: Running, op: str, args: dict[str, object]
) -> None:
    guest, _ = await synced(running, "guest")
    async with guest:
        refused = (await call(guest, 1, op, **args))[-1]
        assert refused["error"]["code"] == "permission_denied"
    assert (await running.hub.connections.get("notes")).status == "running"


async def test_a_guest_override_reaches_a_guest_s_view_and_lasts(running: Running) -> None:
    owner, _ = await synced(running)
    guest, sync = await synced(running, "guest")
    async with owner, guest:
        assert set(texts(sync["entities"])) == {"notes.shopping"}

        await result(owner, 1, "connections.set_guests", entity="notes.diary", guests=True)

        shown = (await receive_until(guest, "connection", id="notes"))[-1]
        assert set(texts(shown["entities"])) == {"notes.shopping", "notes.diary"}
        assert await result(guest, 2, "notes.write", note="notes.diary", text="hi") == "hi"
        view = await result(owner, 3, "connections.get", id="notes")
        assert view["guests"] == {"diary": True}

        # The override is stored: the next run of the connection keeps it.
        await result(owner, 4, "connections.set_enabled", id="notes", enabled=False)
        await result(owner, 5, "connections.set_enabled", id="notes", enabled=True)
        # Slices coalesce: the guest may skip the ones from while it restarted.
        back = (await receive_until(guest, "connection", id="notes"))[-1]
        while len(back["entities"]) < 2:
            back = (await receive_until(guest, "connection", id="notes"))[-1]
        assert set(texts(back["entities"])) == {"notes.shopping", "notes.diary"}

        # No override: the plugin's default again.
        await result(owner, 6, "connections.set_guests", entity="notes.shopping", guests=False)
        await result(owner, 7, "connections.set_guests", entity="notes.diary", guests=None)
        hidden = (await receive_until(guest, "connection", id="notes", connection=None))[-1]
        assert hidden["entities"] == []
        view = await result(owner, 8, "connections.get", id="notes")
        assert view["guests"] == {"shopping": False}


async def test_a_guest_override_needs_a_known_entity(running: Running) -> None:
    owner, _ = await synced(running)
    async with owner:
        unknown = await call(owner, 1, "connections.set_guests", entity="notes.x", guests=True)
        assert unknown[-1]["error"]["code"] == "not_found"
        nowhere = await call(owner, 2, "connections.set_guests", entity="nope.x", guests=True)
        assert nowhere[-1]["error"]["code"] == "not_found"


def test_public_settings_hide_secrets() -> None:
    assert public_settings(LOCKS, {"user": "ann", "password": "pw"}).model_dump() == {
        "values": {"user": "ann"},
        "secrets_set": ["password"],
    }


def test_settings_that_no_longer_validate_show_as_stored_without_secrets() -> None:
    stored = {"user": "ann", "password": "pw", "old": 1}

    assert public_settings(LOCKS, stored).model_dump() == {
        "values": {"user": "ann", "old": 1},
        "secrets_set": ["password"],
    }
