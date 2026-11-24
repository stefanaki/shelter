"""The kernel's operations: connections, clients and pairing, called as on the wire."""

import sqlite3
import time
from collections.abc import AsyncIterator, Callable
from contextlib import closing
from pathlib import Path

import pytest
from pydantic import JsonValue, TypeAdapter
from shelter.admin import add_admin_operations
from shelter.admin.connections import public_settings
from shelter.auth import Pairing
from shelter.forms import form_of
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    Entity,
    InvalidArguments,
    NotFound,
    OpenUrl,
    PermissionDenied,
    Plugin,
    Secret,
    Settings,
    State,
    action,
)
from supervision import GUEST, Kernel, supervising


class NoteState(State):
    text: str


class Note(Entity[NoteState], package="notes"):
    def __init__(self, local_id: str, text: str, *, guests: bool = False) -> None:
        super().__init__(local_id, name=local_id.title(), guests=guests)
        self.state = NoteState(text=text)

    @action("Write a note", guests=True)
    async def write(self, text: str) -> str:
        self.update(text=text)
        return text


class NoteSettings(Settings):
    pass


class Notes(Connection[NoteSettings]):
    # Set by a test: runs when the connection's health is asked for.
    on_health: Callable[[], None] | None = None

    async def start(self) -> None:
        self.add(Note("shopping", "milk", guests=True))
        self.add(Note("diary", "secret"))

    async def health(self) -> str | None:
        if self.on_health is not None:
            self.on_health()
        return None


class LockSettings(Settings):
    user: str
    password: Secret[str]


class Locks(Connection[LockSettings]):
    async def start(self) -> None:
        pass

    @action("Connect your lock account", setup=True)
    async def connect(self) -> OpenUrl:
        return OpenUrl(url=f"https://locks.example/login?user={self.settings.user}")

    @action("Forget the paired locks", setup=True)
    async def forget(self) -> None:
        pass


NOTES = Plugin("notes", "Notes", Notes, types=[Note])
LOCKS = Plugin("locks", "Locks", Locks)
PLUGINS = [NOTES, LOCKS]


@pytest.fixture
def pairing() -> Pairing:
    return Pairing(time.time)


@pytest.fixture
async def kernel(tmp_path: Path, pairing: Pairing) -> AsyncIterator[Kernel]:
    async with supervising(tmp_path, PLUGINS) as kernel:
        add_admin_operations(kernel.supervisor, kernel.clients, pairing)
        await kernel.supervisor.add("notes", {})
        await kernel.until_status("notes", "running")
        yield kernel


ROWS = TypeAdapter(list[dict[str, JsonValue]])
ONE = TypeAdapter(dict[str, JsonValue])


async def admin(kernel: Kernel, op: str, **args: JsonValue) -> JsonValue:
    """Called as a client calls it: the target is the operation's namespace, and the result
    goes on the wire as JSON."""
    namespace = op.partition(".")[0]
    result = await kernel.call(namespace, op, args)
    sent: JsonValue = kernel.operations.catalog.find(op).result.dump_python(result, mode="json")
    return sent


async def listed(kernel: Kernel) -> dict[str, dict[str, JsonValue]]:
    return {str(c["id"]): c for c in ROWS.validate_python(await admin(kernel, "connections.list"))}


async def test_an_owner_sees_the_installed_plugins_and_their_forms(kernel: Kernel) -> None:
    found = ROWS.validate_python(await admin(kernel, "connections.plugins"))

    plugins = {p["id"]: p for p in found}
    assert set(plugins) == {"notes", "locks"}
    assert plugins["locks"]["name"] == "Locks"
    assert "settings" not in plugins["locks"]
    for plugin in PLUGINS:
        assert plugins[plugin.id]["form"] == form_of(plugin.settings).model_dump(mode="json")
    root = form_of(LOCKS.settings).root
    assert root.kind == "object"
    user, password = root.fields
    assert (user.name, user.node.kind) == ("user", "text")
    assert (password.name, password.node.kind) == ("password", "secret")


async def test_an_owner_adds_changes_and_removes_a_connection(kernel: Kernel) -> None:
    added = ONE.validate_python(
        await admin(
            kernel, "connections.add", plugin="locks", settings={"user": "ann", "password": "pw"}
        )
    )
    assert (added["id"], added["plugin"], added["name"], added["enabled"]) == (
        "locks",
        "locks",
        "Locks",
        True,
    )
    assert added["settings"] == {"values": {"user": "ann"}, "secrets_set": ["password"]}
    await kernel.until_status("locks", "running")

    # The form leaves the password out: it keeps its stored value.
    changed = ONE.validate_python(
        await admin(kernel, "connections.change", id="locks", settings={"user": "bob"})
    )
    assert changed["settings"] == {"values": {"user": "bob"}, "secrets_set": ["password"]}

    stopped = ONE.validate_python(
        await admin(kernel, "connections.set_enabled", id="locks", enabled=False)
    )
    assert (stopped["enabled"], stopped["status"]) == (False, "stopped")
    assert stopped["health"] == {"level": "error", "problem": "stopped"}

    connections = await listed(kernel)
    assert list(connections) == ["notes", "locks"]
    assert connections["locks"] == stopped

    assert await admin(kernel, "connections.remove", id="locks") is None
    assert list(await listed(kernel)) == ["notes"]
    with pytest.raises(NotFound, match="locks"):
        await admin(kernel, "connections.set_enabled", id="locks", enabled=True)


async def test_a_refused_change_says_what_is_wrong(kernel: Kernel) -> None:
    with pytest.raises(InvalidArguments, match="password"):
        await admin(kernel, "connections.add", plugin="locks", settings={"user": "ann"})


async def test_an_owner_s_view_names_a_connection_s_setup_actions(kernel: Kernel) -> None:
    await admin(kernel, "connections.add", plugin="locks", settings={"user": "a", "password": "p"})

    connections = await listed(kernel)

    assert connections["locks"]["setup"] == [
        {"op": "locks.connect", "description": "Connect your lock account"},
        {"op": "locks.forget", "description": "Forget the paired locks"},
    ]
    assert connections["notes"]["setup"] == []


async def test_an_owner_runs_a_setup_action_and_a_guest_may_not(kernel: Kernel) -> None:
    await admin(kernel, "connections.add", plugin="locks", settings={"user": "a", "password": "p"})
    await kernel.until_status("locks", "running")

    opened = await kernel.call("locks", "locks.connect")

    assert opened == OpenUrl(url="https://locks.example/login?user=a")
    with pytest.raises(PermissionDenied):
        await kernel.call("locks", "locks.connect", caller=GUEST)


async def test_a_stopped_connection_s_setup_action_is_unavailable(kernel: Kernel) -> None:
    await admin(
        kernel,
        "connections.add",
        plugin="locks",
        settings={"user": "a", "password": "p"},
        enabled=False,
    )

    with pytest.raises(ConnectionUnavailable) as refused:
        await kernel.call("locks", "locks.connect")
    assert refused.value.code == "unavailable"


async def test_a_connection_whose_plugin_is_gone_shows_no_settings_or_actions(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as kernel:
        await kernel.supervisor.add("locks", {"user": "a", "password": "p"})
    async with supervising(tmp_path, [NOTES]) as kernel:
        add_admin_operations(kernel.supervisor, kernel.clients, Pairing(time.time))

        locks = (await listed(kernel))["locks"]

    assert (locks["name"], locks["status"]) == ("locks", "error")
    assert locks["settings"] == {"values": {}, "secrets_set": []}
    assert locks["setup"] == []


async def test_a_connection_removed_while_listed_is_left_out(
    kernel: Kernel, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await kernel.supervisor.add("locks", {"user": "a", "password": "p"}, enabled=False)

    def remove_locks() -> None:
        # Another writer, so the row goes after the list is read and before its health.
        with closing(sqlite3.connect(tmp_path / "shelter.db", isolation_level=None)) as db:
            db.execute("DELETE FROM connections WHERE id = 'locks'")

    monkeypatch.setattr(Notes, "on_health", staticmethod(remove_locks))

    assert list(await listed(kernel)) == ["notes"]


async def test_an_owner_lists_and_revokes_clients(kernel: Kernel) -> None:
    await kernel.clients.create("owner phone", "owner")
    guest, _ = await kernel.clients.create("guest phone", "guest")
    revoked: list[str] = []
    kernel.clients.watch_revoked(revoked.append)

    clients = ROWS.validate_python(await admin(kernel, "clients.list"))

    assert [(c["name"], c["role"]) for c in clients] == [
        ("owner phone", "owner"),
        ("guest phone", "guest"),
    ]
    assert await admin(kernel, "clients.revoke", id=guest.id) is None
    assert revoked == [guest.id]
    assert not kernel.clients.is_paired(guest.id)
    with pytest.raises(NotFound):
        await admin(kernel, "clients.revoke", id=guest.id)


async def test_an_owner_approves_and_denies_pairing_requests(
    kernel: Kernel, pairing: Pairing
) -> None:
    tablet = pairing.create("Tablet")
    tv = pairing.create("TV")

    pending = ROWS.validate_python(await admin(kernel, "pairing.pending"))
    assert [p["name"] for p in pending] == ["Tablet", "TV"]
    assert all("secret" not in p for p in pending)

    approved = ONE.validate_python(
        await admin(kernel, "pairing.approve", code=tablet.code, role="guest", name="Hall tablet")
    )
    assert approved["name"] == "Hall tablet"
    denied = ONE.validate_python(await admin(kernel, "pairing.deny", code=tv.code))
    assert denied["name"] == "TV"

    assert await admin(kernel, "pairing.pending") == []
    checked = pairing.check(tablet.id, tablet.secret)
    assert (checked.status, checked.role) == ("approved", "guest")
    with pytest.raises(NotFound):
        await admin(kernel, "pairing.deny", code=tv.code)


async def test_a_pairing_request_takes_only_a_known_role(kernel: Kernel, pairing: Pairing) -> None:
    tablet = pairing.create("Tablet")

    with pytest.raises(InvalidArguments, match="role"):
        await admin(kernel, "pairing.approve", code=tablet.code, role="admin")


@pytest.mark.parametrize(
    ("op", "args"),
    [
        ("connections.list", {}),
        ("connections.plugins", {}),
        ("connections.remove", {"id": "notes"}),
        ("connections.set_guests", {"entity": "notes.diary", "guests": True}),
        ("clients.list", {}),
        ("pairing.pending", {}),
    ],
)
async def test_a_guest_may_not_call_a_kernel_operation(
    kernel: Kernel, op: str, args: dict[str, JsonValue]
) -> None:
    with pytest.raises(PermissionDenied):
        await kernel.call(op.partition(".")[0], op, args, GUEST)
    assert await kernel.status("notes") == "running"


async def test_the_kernel_s_operations_are_not_in_the_catalog(kernel: Kernel) -> None:
    ids = [spec.id for spec in kernel.operations.catalog.operations()]

    assert ids == ["locks.connect", "locks.forget", "notes.note.write"]
    assert kernel.operations.catalog.find("pairing.approve").id == "pairing.approve"


async def test_a_guest_override_reaches_a_guest_and_lasts(kernel: Kernel) -> None:
    with pytest.raises(PermissionDenied):
        await kernel.call("notes.diary", "notes.note.write", {"text": "hi"}, GUEST)

    await admin(kernel, "connections.set_guests", entity="notes.diary", guests=True)

    assert await kernel.call("notes.diary", "notes.note.write", {"text": "hi"}, GUEST) == "hi"
    assert (await listed(kernel))["notes"]["guests"] == {"diary": True}

    # The override is stored: the next run of the connection keeps it.
    await admin(kernel, "connections.set_enabled", id="notes", enabled=False)
    await admin(kernel, "connections.set_enabled", id="notes", enabled=True)
    await kernel.until_status("notes", "running")
    diary = kernel.registry.info("notes.diary")
    assert diary is not None and diary.guests

    # No override: the plugin's default again.
    await admin(kernel, "connections.set_guests", entity="notes.shopping", guests=False)
    await admin(kernel, "connections.set_guests", entity="notes.diary", guests=None)
    shown = {info.id: info.guests for info in kernel.registry.entities()}
    assert shown == {"notes.shopping": False, "notes.diary": False}
    assert (await listed(kernel))["notes"]["guests"] == {"shopping": False}


async def test_a_guest_override_needs_a_known_entity(kernel: Kernel) -> None:
    with pytest.raises(NotFound):
        await admin(kernel, "connections.set_guests", entity="notes.x", guests=True)
    with pytest.raises(NotFound):
        await admin(kernel, "connections.set_guests", entity="nope.x", guests=True)


def test_public_settings_hide_secrets() -> None:
    assert public_settings(LOCKS, {"user": "ann", "password": "pw"}).model_dump() == {
        "values": {"user": "ann"},
        "secrets_set": ["password"],
    }


def test_settings_that_no_longer_validate_show_as_stored_without_secrets() -> None:
    stored: dict[str, JsonValue] = {"user": "ann", "password": "pw", "old": 1}

    assert public_settings(LOCKS, stored).model_dump() == {
        "values": {"user": "ann", "old": 1},
        "secrets_set": ["password"],
    }
