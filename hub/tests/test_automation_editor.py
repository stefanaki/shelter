"""What the automation editor reads (§6.1): an automation's definition and the operations a
step may use, with their argument schemas. Both are for owners only."""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any

import pytest
from live import NOTES, Running, serve
from shelter.automation.model import SavedAutomation
from shelter.automation.steps import StepOperation
from shelter.config import Config
from shelter.forms.spec import ChoiceNode, ChoiceOption, ObjectNode, Slot
from shelter_core import (
    Connection,
    EntityType,
    InvalidArguments,
    Option,
    PermissionDenied,
    Plugin,
    Ref,
    Settings,
    action,
    query,
)
from test_automation import AUTOMATION, GUEST, MORNING, hub, run, save, until_status, write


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


class Room(EntityType):
    dusty: bool


class Rooms(Connection[ChoreSettings]):
    """A room that offers one way to clean it."""

    async def start(self) -> None:
        self.entities.add("hall", Room, "Hall", options={"modes": ["quick"]}).set(Room(dusty=True))

    @action("Clean a room.")
    async def clean(self, room: Ref[Room], mode: Annotated[str, Option("modes")]) -> None:
        pass


ROOMS = Plugin("rooms", "Rooms", Rooms, types=[Room])


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with hub(tmp_path, latitude=37.98, longitude=23.73) as running:
        yield running


async def test_an_owner_reads_an_automation_as_it_was_saved(home: Running) -> None:
    saved = await save(
        home,
        name="Morning",
        triggers=[MORNING, {"kind": "sun", "event": "sunrise", "offset": -15}],
        conditions=[{"kind": "sun", "sun": "down"}],
        steps=[write("notes.shopping", "coffee"), {"delay": 5}],
        enabled=False,
    )

    found = await run(home, "automation.definition", automation=saved)

    assert isinstance(found, SavedAutomation)
    assert found.model_dump(mode="json", exclude_defaults=True) == {
        "id": "morning",
        "name": "Morning",
        "enabled": False,
        "triggers": [
            MORNING,
            {"kind": "sun", "event": "sunrise", "offset": -15},
        ],
        "conditions": [{"kind": "sun", "sun": "down"}],
        "steps": [write("notes.shopping", "coffee"), {"delay": 5.0}],
    }
    with pytest.raises(InvalidArguments):
        await run(home, "automation.definition", automation="automation.nothing")


async def test_an_owner_gets_the_actions_a_step_may_use(home: Running) -> None:
    await save(home, name="Movie", steps=[write("notes.shopping", "film")])

    found = await run(home, "automation.operations")

    assert all(isinstance(o, StepOperation) for o in found)
    by_id: dict[str, StepOperation] = {o.id: o for o in found}
    assert list(by_id) == sorted(by_id)
    assert {"notes.write", "notes.ping", "automation.run", "automation.enable"} <= set(by_id)
    for refused in ("automation.save", "automation.delete", "automation.runs"):
        assert refused not in by_id
    assert not [op for op in by_id if op.startswith(("connections.", "clients.", "pairing."))]
    write_op = by_id["notes.write"]
    assert write_op.description == "Write a note."
    assert slot(write_op, "note").node == ChoiceNode(
        label="Note",
        help="Entity id",
        options=[
            ChoiceOption(value="notes.diary", label="Notes.diary"),
            ChoiceOption(value="notes.shopping", label="Notes.shopping"),
        ],
    )
    # One entity is still a choice: the person sees which one the step targets.
    run_on = slot(by_id["automation.run"], "automation").node
    assert isinstance(run_on, ChoiceNode)
    assert [o.value for o in run_on.options] == ["automation.movie"]
    properties: dict[str, Any] = write_op.args["properties"]  # type: ignore[assignment]
    assert properties["note"]["enum"] == ["notes.diary", "notes.shopping"]
    run_op: dict[str, Any] = by_id["automation.run"].args["properties"]  # type: ignore[assignment]
    assert run_op["automation"]["enum"] == ["automation.movie"]


async def test_a_step_s_form_offers_the_connections_while_more_than_one_serves_it(
    home: Running,
) -> None:
    await home.hub.connections.add("notes", {}, connection="notes_2")
    await until_status(home, "notes_2", "running")

    found = await run(home, "automation.operations")

    ping = next(o for o in found if o.id == "notes.ping")
    connection = slot(ping, "connection")
    assert connection.required
    assert connection.node == ChoiceNode(
        label="Connection",
        help="The connection to run it on",
        options=[
            ChoiceOption(value="notes", label="Notes"),
            ChoiceOption(value="notes_2", label="Notes 2"),
        ],
    )


async def test_a_step_s_form_offers_an_entity_s_one_option_as_a_choice(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, ROOMS, AUTOMATION], Config()) as running:
        await running.hub.connections.add("rooms", {})
        await until_status(running, "rooms", "running")
        await until_status(running, "automation", "running")

        found = await run(running, "automation.operations")

    clean = next(o for o in found if o.id == "rooms.clean")
    assert slot(clean, "mode").node == ChoiceNode(
        label="Mode", options=[ChoiceOption(value="quick", label="Quick")]
    )


def slot(operation: StepOperation, name: str) -> Slot:
    root = operation.form.root
    assert isinstance(root, ObjectNode)
    return next(s for s in root.fields if s.name == name)


async def test_guests_read_neither(home: Running) -> None:
    scene = await save(home, name="Movie", steps=[write("notes.shopping", "film")])
    with pytest.raises(PermissionDenied):
        await run(home, "automation.definition", GUEST, automation=scene)
    with pytest.raises(PermissionDenied):
        await run(home, "automation.operations", GUEST)


async def test_the_editor_reads_what_it_saves(home: Running) -> None:
    saved = await save(
        home, name="Evening", triggers=[MORNING], steps=[write("notes.diary", "night")]
    )
    found = await run(home, "automation.definition", automation=saved)
    body = found.model_dump(mode="json", exclude={"id"})

    again = await save(home, automation=saved, **body)

    assert again == saved
    assert await run(home, "automation.definition", automation=saved) == found


async def test_steps_offer_no_query_and_nothing_that_asks_first(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, CHORES, AUTOMATION], Config()) as running:
        await running.hub.connections.add("chores", {})
        await until_status(running, "chores", "running")
        await until_status(running, "automation", "running")

        offered = {o.id for o in await run(running, "automation.operations")}

    assert "chores.sweep" in offered
    assert "chores.purge" not in offered
    assert "chores.left" not in offered
    assert "chores.count" not in offered
