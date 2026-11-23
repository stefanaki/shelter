"""The automations plugin (§6.1): saving, running, switching and deleting automations and
scenes through their operations, with the notes plugin as the home they act on."""

import asyncio
import contextlib
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from pathlib import Path
from typing import Any

import pytest
from live import NOTES, WAIT, Note, Running, serve
from shelter.automation import PLUGIN, Automations
from shelter.caller import Caller
from shelter.config import Config
from shelter.discovery import installed
from shelter_core import (
    ConfirmationRequired,
    InvalidArguments,
    NotFound,
    OperationFailed,
    PermissionDenied,
    Plugin,
)
from shelter_core.automation import Automation

OWNER = Caller("owner", "test")
GUEST = Caller("guest", "phone")
DAY = 86400.0


class Clock:
    def __init__(self) -> None:
        self.now = 1_800_000_000.0


CLOCK = Clock()


class TimedAutomations(Automations):
    def now(self) -> float:
        return CLOCK.now


AUTOMATION = Plugin("automation", "Automations", TimedAutomations, single=True)


class HastyAutomations(TimedAutomations):
    run_seconds = 0.2


HASTY = Plugin("automation", "Automations", HastyAutomations, single=True)


@contextlib.asynccontextmanager
async def hub(
    tmp_path: Path, plugin: Plugin = AUTOMATION, **settings: Any
) -> AsyncGenerator[Running]:
    config = Config(plugins={"automation": settings})
    async with serve(tmp_path, [NOTES, plugin], config) as running:
        await until_status(running, "automation", "running")
        yield running


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with hub(tmp_path, latitude=37.98, longitude=23.73, keep_days=2) as running:
        yield running


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def save(running: Running, **args: Any) -> str:
    result = await running.hub.operations.run("automation.save", args, OWNER, confirmed=True)
    assert isinstance(result, dict)
    saved = result["saved"]  # pyright: ignore[reportUnknownVariableType]
    assert isinstance(saved, str)
    return saved


async def run(running: Running, op: str, caller: Caller = OWNER, **args: Any) -> Any:
    return await running.hub.operations.run(op, args, caller, confirmed=True)


def value(running: Running, entity: str) -> Automation:
    state = running.hub.state.get(entity)
    assert state is not None
    assert isinstance(state.value, Automation)
    return state.value


def note(running: Running, entity: str) -> str:
    state = running.hub.state.get(entity)
    assert state is not None
    assert isinstance(state.value, Note)
    return state.value.text


def write(note: str, text: str) -> dict[str, Any]:
    return {"op": "notes.write", "args": {"note": note, "text": text}}


NO_ARGS: dict[str, Any] = {}
MORNING = {"kind": "time", "at": "07:30", "days": ["mon", "tue", "wed", "thu", "fri"]}


def test_the_plugin_ships_with_the_hub() -> None:
    assert PLUGIN in installed()
    assert PLUGIN.single
    assert PLUGIN.operations["automation.save"].meta.confirm
    assert PLUGIN.operations["automation.delete"].meta.confirm
    assert PLUGIN.operations["automation.run"].meta.guests


async def test_a_scene_is_saved_and_run(home: Running) -> None:
    scene = await save(
        home,
        name="Movie night",
        steps=[write("notes.shopping", "popcorn"), {"delay": 0.01}, write("notes.diary", "film")],
    )

    assert scene == "automation.movie_night"
    saved = value(home, scene)
    assert saved.scene
    assert saved.steps == 3
    assert saved.summary == (
        "notes.write note=notes.shopping text=popcorn; wait 0.01 s; "
        "notes.write note=notes.diary text=film"
    )
    assert saved.last_run is None

    done = await run(home, "automation.run", automation=scene)

    assert done.outcome == "ok"
    assert [s.ok for s in done.steps] == [True, True, True]
    assert note(home, "notes.shopping") == "popcorn"
    assert note(home, "notes.diary") == "film"
    ran = value(home, scene)
    assert ran.last_outcome == "ok"
    assert ran.last_run == CLOCK.now
    assert not ran.running

    await run(home, "automation.enable", automation=scene, enabled=False)
    assert not value(home, scene).enabled

    await run(home, "automation.delete", automation=scene)
    assert home.hub.state.get(scene) is None


async def test_an_automation_is_saved_switched_and_deleted(home: Running) -> None:
    morning = await save(
        home,
        name="Morning",
        triggers=[MORNING, {"kind": "sun", "event": "sunrise", "offset": -15}],
        conditions=[{"kind": "state", "entity": "notes.diary", "field": "text", "value": "x"}],
        steps=[write("notes.shopping", "coffee")],
    )

    saved = value(home, morning)
    assert (saved.triggers, saved.enabled) == (2, True)
    assert saved.summary == (
        "weekdays at 07:30 or every day at sunrise -15 min, only if notes.diary text is x: "
        "notes.write note=notes.shopping text=coffee"
    )

    await run(home, "automation.enable", automation=morning, enabled=False)
    assert not value(home, morning).enabled

    again = await save(home, name="Mornings", automation=morning, steps=[{"delay": 1}])
    assert again == morning
    assert value(home, morning).steps == 1
    assert value(home, morning).triggers == 0
    entity = home.hub.operations.running("automation").entity("morning")
    assert entity is not None
    assert entity.name == "Mornings"

    await run(home, "automation.delete", automation=morning)
    assert home.hub.state.get(morning) is None
    with pytest.raises(InvalidArguments):
        await run(home, "automation.run", automation=morning)


async def test_names_give_distinct_ids(home: Running) -> None:
    steps = [write("notes.shopping", "x")]
    first = await save(home, name="Lights off!", steps=steps)
    second = await save(home, name="Lights off", steps=steps)
    greek = await save(home, name="Φώτα", steps=steps)

    assert (first, second, greek) == (
        "automation.lights_off",
        "automation.lights_off_2",
        "automation.automation_1",
    )


async def test_saving_and_deleting_need_a_person(home: Running) -> None:
    with pytest.raises(ConfirmationRequired):
        await home.hub.operations.run(
            "automation.save", {"name": "x", "steps": [{"delay": 1}]}, OWNER
        )
    scene = await save(home, name="Kept", steps=[{"delay": 1}])
    with pytest.raises(ConfirmationRequired):
        await home.hub.operations.run("automation.delete", {"automation": scene}, OWNER)
    assert home.hub.state.get(scene) is not None


@pytest.mark.parametrize(
    ("args", "problem"),
    [
        ({"steps": [{"op": "notes.erase", "args": NO_ARGS}]}, "no such operation"),
        ({"steps": [{"op": "notes.write", "args": {"note": "notes.diary"}}]}, "text"),
        ({"steps": [write("notes.nothing", "x")]}, "notes.nothing"),
        ({"steps": [write("ghost.diary", "x")]}, "ghost.diary"),
        ({"steps": [{"op": "automation.delete", "args": NO_ARGS}]}, "asks a person"),
        ({"steps": [{"op": "connections.remove", "args": NO_ARGS}]}, "hub's own"),
        ({"steps": [{"op": "notes.ping", "args": {"connection": "automation"}}]}, "serves"),
        ({"steps": [{"delay": 601}]}, "delay"),
        ({"steps": [{"delay": 600}] * 4}, "add up"),
        ({"steps": []}, "steps"),
        (
            {"steps": [{"delay": 1}], "conditions": [{"kind": "sun", "sun": "up"}]},
            "need a trigger",
        ),
        ({"steps": [{"delay": 1}], "triggers": [{"kind": "time", "at": "25:00"}]}, "at"),
        (
            {"steps": [{"delay": 1}], "triggers": [MORNING], "conditions": [{"kind": "time"}]},
            "fewer days",
        ),
        ({"steps": [{"delay": 1}], "automation": "automation.nothing"}, "nothing"),
    ],
)
async def test_saving_refuses_what_cannot_run(
    home: Running, args: dict[str, Any], problem: str
) -> None:
    with pytest.raises((InvalidArguments, NotFound), match=problem):
        await save(home, name="Bad", **args)
    assert home.hub.state.get("automation.bad") is None


async def test_saving_gives_a_step_s_issues_at_its_place(home: Running) -> None:
    steps = [{"delay": 1}, {"op": "notes.write", "args": {"note": "notes.diary"}}]
    with pytest.raises(InvalidArguments) as refused:
        await save(home, name="Bad", steps=steps)

    assert str(refused.value) == "step 2: notes.write: text: Field required"
    assert [(i.loc, i.type) for i in refused.value.issues] == [
        (("steps", 1, "args", "text"), "missing")
    ]


async def test_sun_needs_the_home_s_location(tmp_path: Path) -> None:
    async with hub(tmp_path) as running:
        sunrise = {"kind": "sun", "event": "sunrise"}
        with pytest.raises(InvalidArguments, match="latitude and longitude"):
            await save(running, name="Dawn", triggers=[sunrise], steps=[{"delay": 1}])


async def test_a_step_on_a_stopped_connection_s_entity_saves_and_fails_its_run(
    home: Running,
) -> None:
    await home.hub.connections.set_enabled("notes", False)
    await until_status(home, "notes", "stopped")

    scene = await save(home, name="Diary", steps=[write("notes.diary", "x"), {"delay": 0.01}])
    done = await run(home, "automation.run", automation=scene)

    assert done.outcome == "failed"
    assert done.steps[0].error is not None
    assert "not running" in done.steps[0].error
    assert value(home, scene).last_error == done.steps[0].error


async def test_some_steps_failing_is_partial(home: Running) -> None:
    await run(home, "notes.add", local_id="extra")
    scene = await save(
        home, name="Mixed", steps=[write("notes.shopping", "x"), write("notes.extra", "y")]
    )
    # `extra` was added by an operation, so the next run of the connection does not have it.
    await home.hub.connections.set_enabled("notes", False)
    await until_status(home, "notes", "stopped")
    await home.hub.connections.set_enabled("notes", True)
    await until_status(home, "notes", "running")

    done = await run(home, "automation.run", automation=scene)

    assert done.outcome == "partial"
    assert [s.ok for s in done.steps] == [True, False]
    assert value(home, scene).last_outcome == "partial"


async def test_an_automation_runs_a_scene(home: Running) -> None:
    scene = await save(home, name="Popcorn", steps=[write("notes.shopping", "popcorn")])
    outer = await save(
        home,
        name="Evening",
        triggers=[{"kind": "time", "at": "20:00"}],
        steps=[{"op": "automation.run", "args": {"automation": scene}}],
    )

    assert (await run(home, "automation.run", automation=outer)).outcome == "ok"
    assert note(home, "notes.shopping") == "popcorn"
    assert value(home, scene).last_outcome == "ok"


async def test_an_automation_cannot_run_itself(home: Running) -> None:
    loop = await save(home, name="Loop", steps=[{"delay": 0.01}])
    await save(
        home,
        name="Loop",
        automation=loop,
        steps=[{"op": "automation.run", "args": {"automation": loop}}],
    )

    done = await run(home, "automation.run", automation=loop)

    assert done.outcome == "failed"
    assert done.steps[0].error == "Loop is already running"


async def test_guests_run_scenes_only(home: Running) -> None:
    scene = await save(home, name="Movie", steps=[write("notes.shopping", "film")])
    timed = await save(home, name="Timed", triggers=[MORNING], steps=[write("notes.shopping", "x")])

    assert (await run(home, "automation.run", GUEST, automation=scene)).outcome == "ok"
    with pytest.raises(PermissionDenied):
        await run(home, "automation.run", GUEST, automation=timed)
    with pytest.raises(PermissionDenied):
        await run(home, "automation.enable", GUEST, automation=timed, enabled=False)


async def test_runs_older_than_keep_days_are_dropped(home: Running) -> None:
    scene = await save(home, name="Tick", steps=[{"delay": 0.01}])
    other = await save(home, name="Tock", steps=[{"delay": 0.01}])
    start = CLOCK.now
    try:
        first = await run(home, "automation.run", automation=scene)
        CLOCK.now = start + DAY
        second = await run(home, "automation.run", automation=scene)
        CLOCK.now = start + 2.5 * DAY
        third = await run(home, "automation.run", automation=other)

        assert await run(home, "automation.runs", automation=other) == [third]
        kept = await run(home, "automation.runs", automation=scene)
        assert [r.id for r in kept] == [second.id]
        assert first.id != second.id
        assert kept[0].steps == second.steps
        assert kept[0].automation == scene
    finally:
        CLOCK.now = start


async def test_automations_and_their_last_runs_come_back_after_a_restart(
    tmp_path: Path,
) -> None:
    async with hub(tmp_path) as running:
        scene = await save(running, name="Movie", steps=[write("notes.shopping", "film")])
        timed = await save(
            running,
            name="Timed",
            enabled=False,
            triggers=[MORNING],
            steps=[write("notes.shopping", "x")],
        )
        await run(running, "automation.run", automation=scene)
        before = (value(running, scene), value(running, timed))

    async with hub(tmp_path) as running:
        await until(lambda: running.hub.state.get(timed) is not None)
        assert (value(running, scene), value(running, timed)) == before
        assert await run(running, "automation.run", GUEST, automation=scene)
        assert len(await run(running, "automation.runs", automation=scene)) == 2


async def test_a_run_of_an_automation_is_refused_while_it_runs(home: Running) -> None:
    slow = await save(home, name="Slow", steps=[{"delay": 0.3}])
    first = asyncio.create_task(run(home, "automation.run", automation=slow))
    await until(lambda: value(home, slow).running)

    with pytest.raises(OperationFailed, match="already running"):
        await run(home, "automation.run", automation=slow)
    assert (await first).outcome == "ok"
    assert not value(home, slow).running


async def test_a_run_that_lasts_too_long_fails_its_remaining_steps(tmp_path: Path) -> None:
    async with hub(tmp_path, HASTY) as running:
        slow = await save(
            running,
            name="Slow",
            steps=[write("notes.shopping", "x"), {"delay": 1}, write("notes.diary", "y")],
        )

        done = await run(running, "automation.run", automation=slow)

        assert [s.ok for s in done.steps] == [True, False, False]
        assert done.outcome == "partial"
        assert "took over" in (done.error or "")
        assert await run(running, "automation.runs", automation=slow) == [done]
        assert note(running, "notes.diary") == "secret"


async def test_an_edit_keeps_enabled_unless_given(home: Running) -> None:
    timed = await save(home, name="Timed", triggers=[MORNING], steps=[{"delay": 1}])
    await run(home, "automation.enable", automation=timed, enabled=False)

    await save(home, name="Timed", automation=timed, triggers=[MORNING], steps=[{"delay": 2}])
    assert not value(home, timed).enabled
    await save(home, name="Timed", automation=timed, enabled=True, steps=[{"delay": 2}])
    assert value(home, timed).enabled


async def test_a_run_is_kept_when_its_automation_changes_meanwhile(home: Running) -> None:
    slow = await save(home, name="Slow", triggers=[MORNING], steps=[{"delay": 0.3}])
    first = asyncio.create_task(run(home, "automation.run", automation=slow))
    await until(lambda: value(home, slow).running)
    await run(home, "automation.enable", automation=slow, enabled=False)

    done = await first

    assert await run(home, "automation.runs", automation=slow) == [done]
    assert value(home, slow).last_run == done.started_at


async def test_a_run_outlived_by_a_delete_is_not_kept(home: Running) -> None:
    slow = await save(home, name="Slow", steps=[{"delay": 0.3}])
    first = asyncio.create_task(run(home, "automation.run", automation=slow))
    await until(lambda: value(home, slow).running)
    await run(home, "automation.delete", automation=slow)
    again = await save(home, name="Slow", steps=[{"delay": 0.01}])
    assert again == slow

    second = await run(home, "automation.run", automation=again)
    await first

    assert await run(home, "automation.runs", automation=again) == [second]
