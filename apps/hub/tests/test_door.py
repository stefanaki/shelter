from pathlib import Path

import pytest
from shelter_core import (
    Caller,
    Change,
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    Entity,
    EntityAdded,
    EntityRemoved,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Settings,
    State,
    StateChanged,
    action,
)
from supervision import SupervisedHub, supervising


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

    @action("Erase a note")
    async def erase(self) -> None:
        self.update(text="")


class Diary(Note, package="notes"):
    pass


class Page[S: NoteState](Entity[S], helper=True):
    pass


class NotesSettings(Settings):
    pass


class Notes(Connection[NotesSettings]):
    async def start(self) -> None:
        self.add(Note("shopping", "milk", guests=True))
        self.add(Diary("diary", "secret"))

    @action("Add a note")
    async def add_note(self, local_id: str) -> None:
        self.add(Note(local_id, ""))


class WatcherSettings(Settings):
    pass


class Watcher(Connection[WatcherSettings]):
    def __init__(self, host: ConnectionHost[WatcherSettings]) -> None:
        super().__init__(host)
        self.changes: list[Change] = []
        self.diary: list[Change] = []
        self.revoked: list[str] = []

    async def start(self) -> None:
        self.hub.watch(self.changes.append, type=Note)
        self.hub.watch(self.diary.append, entity="notes.diary")
        self.hub.clients.watch_revoked(self.revoked.append)


NOTES = Plugin("notes", "Notes", Notes, types=[Note, Diary])
WATCHER = Plugin("watcher", "Watcher", Watcher)


async def home(hub: SupervisedHub) -> Watcher:
    await hub.supervisor.add("notes", {})
    await hub.supervisor.add("watcher", {})
    await hub.until_status("notes", "running")
    await hub.until_status("watcher", "running")
    return hub.running("watcher", Watcher)


async def test_a_connection_reads_other_connections_entities(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        door = (await home(hub)).hub

        shopping = door.state("notes.shopping")
        assert shopping is not None
        assert (shopping.value, shopping.status) == (NoteState(text="milk"), "live")
        assert door.state("notes.nothing") is None
        assert [e.id for e in door.entities(Note)] == ["notes.shopping", "notes.diary"]
        assert [e.id for e in door.entities(Diary)] == ["notes.diary"]
        assert len(door.entities()) == 2
        with pytest.raises(PluginContractError, match="helper"):
            door.entities(Page)


async def test_a_listed_entity_carries_the_owner_s_guest_override(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        door = (await home(hub)).hub

        await hub.supervisor.set_guests("notes.diary", True)

        assert {e.id: e.guests for e in door.entities(Note)} == {
            "notes.shopping": True,
            "notes.diary": True,
        }


async def test_a_connection_asks_what_a_role_sees(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        door = (await home(hub)).hub

        assert door.sees("owner", "notes.diary")
        assert door.sees("guest", "notes.shopping")
        assert not door.sees("guest", "notes.diary")
        # One that is not there reads as one a guest may not see.
        assert not door.sees("guest", "notes.nothing")
        assert not door.sees("owner", "notes.nothing")

        await hub.supervisor.set_guests("notes.diary", True)
        assert door.sees("guest", "notes.diary")

        # A disabled connection's entities are not listed.
        await hub.supervisor.set_enabled("notes", False)
        assert not door.sees("owner", "notes.shopping")


async def test_a_connection_follows_other_connections_entities(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        watcher = await home(hub)
        watcher.changes.clear()

        await hub.call("notes.shopping", "notes.note.write", {"text": "bread"})
        await hub.call("notes.diary", "notes.note.write", {"text": "dear"})
        await hub.call("notes", "notes.add_note", {"local_id": "todo"})

        assert [(type(c).__name__, c.entity) for c in watcher.changes] == [
            ("StateChanged", "notes.shopping"),
            ("StateChanged", "notes.diary"),
            ("EntityAdded", "notes.todo"),
            ("StateChanged", "notes.todo"),
        ]
        assert [c.entity for c in watcher.diary if isinstance(c, StateChanged)] == ["notes.diary"]


async def test_a_connection_calls_other_connections_entities_through_proxies(
    tmp_path: Path,
) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        door = (await home(hub)).hub

        assert await door.get(Note, "notes.diary").write("dear") == "dear"
        notes = door.all(Note)

        assert [note.id for note in notes] == ["notes.shopping", "notes.diary"]
        diary = hub.registry.state("notes.diary")
        assert diary is not None and diary.value == NoteState(text="dear")


async def test_a_connection_calls_by_name_as_the_hub(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        door = (await home(hub)).hub

        # Owner-only, and run without a client.
        await door.call("notes.diary", "notes.note.erase")

        diary = hub.registry.state("notes.diary")
        assert diary is not None and diary.value == NoteState(text="")
        with pytest.raises(PermissionDenied):
            await door.call("notes.diary", "notes.note.erase", caller=Caller("guest", "visitor"))
        assert door.catalog.spec("notes.note.write").meta.guests


async def test_a_connection_sees_the_paired_clients_and_the_public_url(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER], public_url="https://home.test") as hub:
        watcher = await home(hub)
        phone, _ = await hub.clients.create("Phone", "owner")

        await hub.clients.revoke(phone.id)

        assert watcher.hub.public_url == "https://home.test"
        assert watcher.hub.clients.paired() == []
        assert watcher.revoked == [phone.id]


async def test_a_stopped_connection_loses_its_watchers(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        stopped = await home(hub)
        phone, _ = await hub.clients.create("Phone", "owner")

        await hub.supervisor.set_enabled("watcher", False)
        stopped.changes.clear()
        await hub.call("notes.shopping", "notes.note.write", {"text": "tea"})
        await hub.clients.revoke(phone.id)

        assert stopped.changes == []
        assert stopped.revoked == []
        with pytest.raises(ConnectionUnavailable):
            stopped.hub.watch(stopped.changes.append)

        await hub.supervisor.set_enabled("watcher", True)
        await hub.until_status("watcher", "running")
        await hub.call("notes.shopping", "notes.note.write", {"text": "jam"})

        assert stopped.changes == []
        assert [c.entity for c in hub.running("watcher", Watcher).changes] == ["notes.shopping"]


async def test_a_watcher_hears_entities_leave_and_come_back(tmp_path: Path) -> None:
    async with supervising(tmp_path, [NOTES, WATCHER]) as hub:
        watcher = await home(hub)
        watcher.changes.clear()

        await hub.supervisor.set_enabled("notes", False)
        await hub.supervisor.set_enabled("notes", True)
        await hub.until_status("notes", "running")

        removed = {c.entity for c in watcher.changes if isinstance(c, EntityRemoved)}
        added = {c.entity for c in watcher.changes if isinstance(c, EntityAdded)}
        assert removed == added == {"notes.diary", "notes.shopping"}
