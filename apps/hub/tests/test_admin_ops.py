import sqlite3
import time
from collections.abc import AsyncIterator, Callable
from contextlib import closing
from pathlib import Path

import pytest
from hub_ops import add_hub_operations
from pydantic import JsonValue, TypeAdapter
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
from supervision import GUEST, SupervisedHub, supervising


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
async def hub(tmp_path: Path, pairing: Pairing) -> AsyncIterator[SupervisedHub]:
    async with supervising(tmp_path, PLUGINS) as hub:
        add_hub_operations(hub, pairing)
        await hub.supervisor.add("notes", {})
        await hub.until_status("notes", "running")
        yield hub


ROWS = TypeAdapter(list[dict[str, JsonValue]])
ONE = TypeAdapter(dict[str, JsonValue])


async def admin(hub: SupervisedHub, op: str, **args: JsonValue) -> JsonValue:
    """Called as a client calls it: the target is the operation's namespace, and the result
    goes on the wire as JSON."""
    namespace = op.partition(".")[0]
    result = await hub.call(namespace, op, args)
    sent: JsonValue = hub.operations.catalog.find(op).result.dump_python(result, mode="json")
    return sent


async def listed(hub: SupervisedHub) -> dict[str, dict[str, JsonValue]]:
    return {str(c["id"]): c for c in ROWS.validate_python(await admin(hub, "connections.list"))}


async def test_an_owner_sees_the_installed_plugins_and_their_forms(hub: SupervisedHub) -> None:
    found = ROWS.validate_python(await admin(hub, "connections.plugins"))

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


async def test_an_owner_adds_changes_and_removes_a_connection(hub: SupervisedHub) -> None:
    added = ONE.validate_python(
        await admin(
            hub, "connections.add", plugin="locks", settings={"user": "ann", "password": "pw"}
        )
    )
    assert (added["id"], added["plugin"], added["name"], added["enabled"]) == (
        "locks",
        "locks",
        "Locks",
        True,
    )
    assert added["settings"] == {"values": {"user": "ann"}, "secrets_set": ["password"]}
    assert added["ui"] is None
    await hub.until_status("locks", "running")

    # The form leaves the password out: it keeps its stored value.
    changed = ONE.validate_python(
        await admin(hub, "connections.change", id="locks", settings={"user": "bob"})
    )
    assert changed["settings"] == {"values": {"user": "bob"}, "secrets_set": ["password"]}

    stopped = ONE.validate_python(
        await admin(hub, "connections.set_enabled", id="locks", enabled=False)
    )
    assert (stopped["enabled"], stopped["status"]) == (False, "stopped")
    assert stopped["health"] == {"level": "error", "problem": "stopped"}

    connections = await listed(hub)
    assert list(connections) == ["notes", "locks"]
    assert connections["locks"] == stopped

    assert await admin(hub, "connections.remove", id="locks") is None
    assert list(await listed(hub)) == ["notes"]
    with pytest.raises(NotFound, match="locks"):
        await admin(hub, "connections.set_enabled", id="locks", enabled=True)


async def test_a_connection_is_named_after_its_plugin_and_the_rest_of_its_id(
    hub: SupervisedHub,
) -> None:
    await admin(hub, "connections.add", plugin="notes", settings={}, id="notes_kitchen_2")

    connections = await listed(hub)
    assert (connections["notes"]["name"], connections["notes_kitchen_2"]["name"]) == (
        "Notes",
        "Notes · Kitchen 2",
    )


async def test_an_owner_names_a_connection_and_clears_its_name(hub: SupervisedHub) -> None:
    added = ONE.validate_python(
        await admin(
            hub,
            "connections.add",
            plugin="notes",
            settings={},
            id="notes_2",
            name="  Shopping lists ",
        )
    )
    assert (added["name"], added["own_name"], added["default_name"]) == (
        "Shopping lists",
        "Shopping lists",
        "Notes · 2",
    )
    await hub.until_status("notes_2", "running")

    renamed = ONE.validate_python(await admin(hub, "connections.rename", id="notes", name="Diary"))
    assert renamed["name"] == "Diary"
    # Its running life goes on: a name is no setting.
    assert hub.supervisor.running("notes") is not None
    assert [p.names for p in hub.operations.catalog.plugins() if p.id == "notes"] == [
        {"notes": "Diary", "notes_2": "Shopping lists"}
    ]

    cleared = ONE.validate_python(await admin(hub, "connections.rename", id="notes", name=" "))
    assert (cleared["name"], cleared["own_name"]) == ("Notes", None)
    with pytest.raises(NotFound, match="attic"):
        await admin(hub, "connections.rename", id="attic", name="Attic")
    with pytest.raises(InvalidArguments) as long:
        await admin(hub, "connections.rename", id="notes", name="x" * 101)
    assert [issue.loc for issue in long.value.issues] == [("name",)]
    assert (await listed(hub))["notes"]["name"] == "Notes"


async def test_a_refused_change_says_what_is_wrong(hub: SupervisedHub) -> None:
    with pytest.raises(InvalidArguments, match="password"):
        await admin(hub, "connections.add", plugin="locks", settings={"user": "ann"})


async def test_an_owner_s_view_names_a_connection_s_setup_actions(hub: SupervisedHub) -> None:
    await admin(hub, "connections.add", plugin="locks", settings={"user": "a", "password": "p"})

    connections = await listed(hub)

    assert connections["locks"]["setup"] == [
        {"op": "locks.connect", "description": "Connect your lock account"},
        {"op": "locks.forget", "description": "Forget the paired locks"},
    ]
    assert connections["notes"]["setup"] == []


async def test_an_owner_runs_a_setup_action_and_a_guest_may_not(hub: SupervisedHub) -> None:
    await admin(hub, "connections.add", plugin="locks", settings={"user": "a", "password": "p"})
    await hub.until_status("locks", "running")

    opened = await hub.call("locks", "locks.connect")

    assert opened == OpenUrl(url="https://locks.example/login?user=a")
    with pytest.raises(PermissionDenied):
        await hub.call("locks", "locks.connect", caller=GUEST)


async def test_a_stopped_connection_s_setup_action_is_unavailable(hub: SupervisedHub) -> None:
    await admin(
        hub,
        "connections.add",
        plugin="locks",
        settings={"user": "a", "password": "p"},
        enabled=False,
    )

    with pytest.raises(ConnectionUnavailable) as refused:
        await hub.call("locks", "locks.connect")
    assert refused.value.code == "unavailable"


async def test_a_connection_whose_plugin_is_gone_shows_no_settings_or_actions(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, PLUGINS) as hub:
        await hub.supervisor.add("locks", {"user": "a", "password": "p"})
    async with supervising(tmp_path, [NOTES]) as hub:
        add_hub_operations(hub)

        locks = (await listed(hub))["locks"]

    assert (locks["name"], locks["status"]) == ("locks", "error")
    assert locks["settings"] == {"values": {}, "secrets_set": []}
    assert locks["setup"] == []


async def test_a_connection_removed_while_listed_is_left_out(
    hub: SupervisedHub, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    await hub.supervisor.add("locks", {"user": "a", "password": "p"}, enabled=False)

    def remove_locks() -> None:
        # Another writer, so the row goes after the list is read and before its health.
        with closing(sqlite3.connect(tmp_path / "shelter.db", isolation_level=None)) as db:
            db.execute("DELETE FROM connections WHERE id = 'locks'")

    monkeypatch.setattr(Notes, "on_health", staticmethod(remove_locks))

    assert list(await listed(hub)) == ["notes"]


async def test_an_owner_lists_and_revokes_clients(hub: SupervisedHub) -> None:
    await hub.clients.create("owner phone", "owner")
    guest, _ = await hub.clients.create("guest phone", "guest")
    revoked: list[str] = []
    hub.clients.watch_revoked(revoked.append)

    clients = ROWS.validate_python(await admin(hub, "clients.list"))

    assert [(c["name"], c["role"]) for c in clients] == [
        ("owner phone", "owner"),
        ("guest phone", "guest"),
    ]
    assert await admin(hub, "clients.revoke", id=guest.id) is None
    assert revoked == [guest.id]
    assert not hub.clients.is_paired(guest.id)
    with pytest.raises(NotFound):
        await admin(hub, "clients.revoke", id=guest.id)


async def test_an_owner_approves_and_denies_pairing_requests(
    hub: SupervisedHub, pairing: Pairing
) -> None:
    tablet = pairing.create("Tablet")
    tv = pairing.create("TV")

    pending = ROWS.validate_python(await admin(hub, "pairing.pending"))
    assert [p["name"] for p in pending] == ["Tablet", "TV"]
    assert all("secret" not in p for p in pending)

    approved = ONE.validate_python(
        await admin(hub, "pairing.approve", code=tablet.code, role="guest", name="Hall tablet")
    )
    assert approved["name"] == "Hall tablet"
    denied = ONE.validate_python(await admin(hub, "pairing.deny", code=tv.code))
    assert denied["name"] == "TV"

    assert await admin(hub, "pairing.pending") == []
    checked = pairing.check(tablet.id, tablet.secret)
    assert (checked.status, checked.role) == ("approved", "guest")
    with pytest.raises(NotFound):
        await admin(hub, "pairing.deny", code=tv.code)


async def test_a_pairing_request_takes_only_a_known_role(
    hub: SupervisedHub, pairing: Pairing
) -> None:
    tablet = pairing.create("Tablet")

    with pytest.raises(InvalidArguments, match="role"):
        await admin(hub, "pairing.approve", code=tablet.code, role="admin")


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
async def test_a_guest_may_not_call_a_hub_operation(
    hub: SupervisedHub, op: str, args: dict[str, JsonValue]
) -> None:
    with pytest.raises(PermissionDenied):
        await hub.call(op.partition(".")[0], op, args, GUEST)
    assert await hub.status("notes") == "running"


async def test_the_hub_s_operations_are_not_in_the_catalog(hub: SupervisedHub) -> None:
    ids = [spec.id for spec in hub.operations.catalog.operations()]

    assert ids == ["locks.connect", "locks.forget", "notes.note.write"]
    assert hub.operations.catalog.find("pairing.approve").id == "pairing.approve"


async def test_a_guest_override_reaches_a_guest_and_lasts(hub: SupervisedHub) -> None:
    with pytest.raises(PermissionDenied):
        await hub.call("notes.diary", "notes.note.write", {"text": "hi"}, GUEST)

    await admin(hub, "connections.set_guests", entity="notes.diary", guests=True)

    assert await hub.call("notes.diary", "notes.note.write", {"text": "hi"}, GUEST) == "hi"
    assert (await listed(hub))["notes"]["guests"] == {"diary": True}

    # The override is stored: the next run of the connection keeps it.
    await admin(hub, "connections.set_enabled", id="notes", enabled=False)
    await admin(hub, "connections.set_enabled", id="notes", enabled=True)
    await hub.until_status("notes", "running")
    diary = hub.registry.info("notes.diary")
    assert diary is not None and diary.guests

    # No override: the plugin's default again.
    await admin(hub, "connections.set_guests", entity="notes.shopping", guests=False)
    await admin(hub, "connections.set_guests", entity="notes.diary", guests=None)
    shown = {info.id: info.guests for info in hub.registry.entities()}
    assert shown == {"notes.shopping": False, "notes.diary": False}
    assert (await listed(hub))["notes"]["guests"] == {"shopping": False}


async def test_a_guest_override_needs_a_known_entity(hub: SupervisedHub) -> None:
    with pytest.raises(NotFound):
        await admin(hub, "connections.set_guests", entity="notes.x", guests=True)
    with pytest.raises(NotFound):
        await admin(hub, "connections.set_guests", entity="nope.x", guests=True)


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
