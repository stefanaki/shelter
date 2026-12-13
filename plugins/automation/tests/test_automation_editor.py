from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated

import pytest
from automation_home import Home, serve
from pydantic import ConfigDict, Field, TypeAdapter
from shelter_automation.events import TypeEvents
from shelter_automation.model import SavedAutomation
from shelter_automation.steps import StepOperation
from shelter_core import (
    Connection,
    Entity,
    NotFound,
    OneOf,
    PermissionDenied,
    Plugin,
    Settings,
    State,
    action,
    query,
)
from shelter_core.form_spec import ChoiceNode, ChoiceOption, ObjectNode, Slot, TextNode
from supervision import GUEST
from test_automation import MORNING, write


class ChoreSettings(Settings):
    pass


class Chores(Connection[ChoreSettings]):
    """One operation a step may use, and ones it may not."""

    async def start(self) -> None:
        pass

    @action("Throw everything away.", confirm=True)
    async def purge(self) -> None:
        pass

    @query("What is left to do.")
    async def left(self) -> list[str]:
        return []

    @action("Count the dust.", ui=False)
    async def count(self) -> None:
        pass

    @action("Sweep the floor.")
    async def sweep(self) -> None:
        pass


CHORES = Plugin("chores", "Chores", Chores)
OPERATIONS = TypeAdapter(list[StepOperation], config=ConfigDict(strict=True))
EVENTS = TypeAdapter(list[TypeEvents], config=ConfigDict(strict=True))


class RoomState(State):
    dusty: bool
    modes: list[str] = Field(default_factory=list[str])


class Room(Entity[RoomState], package="rooms"):
    """A room that offers one way to clean it."""

    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name=local_id.title())
        self.state = RoomState(dusty=True, modes=["quick"])

    @action("Clean a room.")
    async def clean(self, mode: Annotated[str, OneOf("modes")]) -> None:
        pass


class Rooms(Connection[ChoreSettings]):
    async def start(self) -> None:
        self.add(Room("hall"))


ROOMS = Plugin("rooms", "Rooms", Rooms, types=[Room])


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Home]:
    async with serve(tmp_path, plugins=[CHORES, ROOMS], latitude=37.98, longitude=23.73) as running:
        yield running


async def operations(home: Home) -> dict[str, StepOperation]:
    found = await home.call("automation", "automation.operations")
    return {o.id: o for o in OPERATIONS.validate_python(found)}


def slot(operation: StepOperation, name: str) -> Slot:
    root = operation.form.root
    assert isinstance(root, ObjectNode)
    return next(s for s in root.fields if s.name == name)


async def test_an_owner_reads_an_automation_as_it_was_saved(home: Home) -> None:
    saved = await home.save(
        name="Morning",
        triggers=[MORNING, {"kind": "sun", "event": "sunrise", "offset": -15}],
        conditions=[{"kind": "sun", "sun": "down"}],
        steps=[write("notes.shopping", "coffee"), {"delay": 5}],
        enabled=False,
    )

    found = await home.call(saved, "automation.automation.definition")

    assert isinstance(found, SavedAutomation)
    assert found.model_dump(mode="json", exclude_defaults=True) == {
        "id": "morning",
        "name": "Morning",
        "enabled": False,
        "triggers": [MORNING, {"kind": "sun", "event": "sunrise", "offset": -15}],
        "conditions": [{"kind": "sun", "sun": "down"}],
        "steps": [write("notes.shopping", "coffee"), {"delay": 5.0}],
    }
    with pytest.raises(NotFound):
        await home.call("automation.nothing", "automation.automation.definition")


async def test_an_owner_gets_the_actions_a_step_may_use(home: Home) -> None:
    movie = await home.save(name="Movie", steps=[write("notes.shopping", "film")])

    by_id = await operations(home)

    assert list(by_id) == sorted(by_id)
    assert {
        "notes.note.write",
        "notes.ping",
        "automation.automation.run",
        "automation.automation.enable",
    } <= set(by_id)
    for refused in (
        "automation.save",
        "automation.automation.delete",
        "automation.automation.runs",
        "automation.operations",
    ):
        assert refused not in by_id
    assert not [op for op in by_id if op.startswith(("connections.", "clients.", "pairing."))]
    write_op = by_id["notes.note.write"]
    assert write_op.description == "Write a note."
    assert write_op.targets == ["notes.diary", "notes.shopping"]
    assert slot(write_op, "text").node == TextNode(label="Text")
    assert by_id["automation.automation.run"].targets == [movie]


async def test_a_step_targets_the_connections_that_serve_it(home: Home) -> None:
    await home.hub.supervisor.add("notes", {}, connection="notes_2")
    await home.hub.until_status("notes_2", "running")

    ping = (await operations(home))["notes.ping"]

    assert ping.targets == ["notes", "notes_2"]
    # Named as the hub names a connection: by its plugin and the rest of its id.
    assert ping.names == {"notes": "Notes", "notes_2": "Notes · 2"}

    # Or as its owner named it.
    await home.hub.supervisor.rename("notes_2", "Shopping lists")
    ping = (await operations(home))["notes.ping"]
    assert ping.names["notes_2"] == "Shopping lists"


async def test_an_entity_target_is_left_to_the_ui_to_name(home: Home) -> None:
    await home.hub.supervisor.add("rooms", {})
    await home.hub.until_status("rooms", "running")

    clean = (await operations(home))["rooms.room.clean"]

    assert clean.names == {}


async def test_a_step_s_form_offers_an_entity_s_one_option_as_a_choice(home: Home) -> None:
    await home.hub.supervisor.add("rooms", {})
    await home.hub.until_status("rooms", "running")

    clean = (await operations(home))["rooms.room.clean"]

    assert clean.targets == ["rooms.hall"]
    assert slot(clean, "mode").node == ChoiceNode(
        label="Mode", options=[ChoiceOption(value="quick", label="Quick")]
    )


async def test_steps_offer_no_query_and_nothing_that_asks_first(home: Home) -> None:
    await home.hub.supervisor.add("chores", {})
    await home.hub.until_status("chores", "running")

    offered = set(await operations(home))

    assert "chores.sweep" in offered
    assert "chores.purge" not in offered
    assert "chores.left" not in offered
    assert "chores.count" not in offered


async def test_an_owner_gets_the_events_a_trigger_may_wait_for(home: Home) -> None:
    types = EVENTS.validate_python(await home.call("automation", "automation.events"))

    (notes,) = [t for t in types if t.type == "notes.note"]
    assert [e.id for e in notes.events] == ["notes.pressed", "notes.released"]
    pressed = notes.events[0]
    assert pressed.schema_["required"] == ["times"]
    assert pressed.model_dump(mode="json")["schema"] == pressed.schema_


async def test_guests_read_none_of_them(home: Home) -> None:
    scene = await home.save(name="Movie", steps=[write("notes.shopping", "film")])

    with pytest.raises(PermissionDenied):
        await home.hub.call(scene, "automation.automation.definition", {}, GUEST)
    with pytest.raises(PermissionDenied):
        await home.hub.call(scene, "automation.automation.runs", {}, GUEST)
    for op in ("automation.operations", "automation.events"):
        with pytest.raises(PermissionDenied):
            await home.hub.call("automation", op, {}, GUEST)


async def test_the_editor_reads_what_it_saves(home: Home) -> None:
    saved = await home.save(
        name="Evening", triggers=[MORNING], steps=[write("notes.diary", "night")]
    )
    found = await home.call(saved, "automation.automation.definition")
    assert isinstance(found, SavedAutomation)
    body = found.model_dump(mode="json", exclude={"id"})

    again = await home.save(automation=saved, **body)

    assert again == saved
    assert await home.call(saved, "automation.automation.definition") == found
