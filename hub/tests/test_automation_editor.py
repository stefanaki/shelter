"""What the automation editor reads (§6.1): an automation's definition and the operations a
step may use, with their argument schemas. Both are for owners only."""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from live import NOTES, Running, serve
from shelter.automation.model import SavedAutomation
from shelter.automation.steps import StepOperation
from shelter.config import Config
from shelter_core import (
    Connection,
    InvalidArguments,
    PermissionDenied,
    Plugin,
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
    properties: dict[str, Any] = write_op.args["properties"]  # type: ignore[assignment]
    assert properties["note"]["enum"] == ["notes.diary", "notes.shopping"]
    run_op: dict[str, Any] = by_id["automation.run"].args["properties"]  # type: ignore[assignment]
    assert run_op["automation"]["enum"] == ["automation.movie"]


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
