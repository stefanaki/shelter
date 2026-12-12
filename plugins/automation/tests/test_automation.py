import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from automation_home import Home, serve, until
from pydantic import JsonValue
from shelter.discovery import installed
from shelter_automation import PLUGIN
from shelter_automation.runs import Run
from shelter_core import (
    ConfirmationRequired,
    Connection,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationFailed,
    PermissionDenied,
    Plugin,
    Settings,
    action,
)
from supervision import GUEST

DAY = 86400.0
NO_ARGS: dict[str, Any] = {}
DELAY: dict[str, JsonValue] = {"delay": 1}
MORNING = {"kind": "time", "at": "07:30", "days": ["mon", "tue", "wed", "thu", "fri"]}


class NoSettings(Settings):
    pass


class Safe(Connection[NoSettings]):
    async def start(self) -> None:
        pass

    @action("Open the safe.", confirm=True)
    async def open(self) -> None:
        pass

    @action("Pair the safe.", setup=True, agent=False, ui=False)
    async def pair(self) -> None:
        pass

    @action("Forget the code.", agent=False, ui=False)
    async def forget(self) -> None:
        pass


SAFE = Plugin("safe", "Safe", Safe)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Home]:
    async with serve(tmp_path, latitude=37.98, longitude=23.73, keep_days=2) as running:
        yield running


def write(note: str, text: str) -> dict[str, Any]:
    return {"target": note, "op": "notes.note.write", "args": {"text": text}}


def test_the_plugin_is_installed() -> None:
    assert PLUGIN in installed()
    assert [t.type_id for t in PLUGIN.types] == ["automation.automation"]
    assert PLUGIN.operations["automation.save"].meta.confirm
    assert PLUGIN.operations["automation.automation.delete"].meta.confirm
    assert PLUGIN.operations["automation.automation.run"].meta.guests


async def test_a_scene_is_saved_and_run(home: Home) -> None:
    scene = await home.save(
        name="Movie night",
        steps=[write("notes.shopping", "popcorn"), {"delay": 0.01}, write("notes.diary", "film")],
    )

    assert scene == "automation.movie_night"
    saved = home.value(scene)
    assert saved.scene
    assert saved.steps == 3
    assert saved.summary == (
        "notes.note.write notes.shopping text=popcorn; wait 0.01 s; "
        "notes.note.write notes.diary text=film"
    )
    assert saved.last_run is None
    info = home.hub.registry.info(scene)
    assert info is not None and info.guests

    done = await home.run(scene)

    assert done.outcome == "ok"
    assert [s.ok for s in done.steps] == [True, True, True]
    assert home.note("notes.shopping") == "popcorn"
    assert home.note("notes.diary") == "film"
    ran = home.value(scene)
    assert ran.last_outcome == "ok"
    assert ran.last_run == home.clock.now
    assert not ran.running

    await home.enable(scene, False)
    assert not home.value(scene).enabled

    await home.delete(scene)
    assert home.hub.registry.state(scene) is None


async def test_an_automation_is_saved_switched_and_deleted(home: Home) -> None:
    morning = await home.save(
        name="Morning",
        triggers=[MORNING, {"kind": "sun", "event": "sunrise", "offset": -15}],
        conditions=[{"kind": "state", "entity": "notes.diary", "field": "text", "value": "x"}],
        steps=[write("notes.shopping", "coffee")],
    )

    saved = home.value(morning)
    assert (saved.triggers, saved.enabled) == (2, True)
    assert saved.summary == (
        "weekdays at 07:30 or every day at sunrise -15 min, only if notes.diary text is x: "
        "notes.note.write notes.shopping text=coffee"
    )
    info = home.hub.registry.info(morning)
    assert info is not None and not info.guests

    await home.enable(morning, False)
    assert not home.value(morning).enabled

    again = await home.save(name="Mornings", automation=morning, steps=[{"delay": 1}])
    assert again == morning
    assert home.value(morning).steps == 1
    assert home.value(morning).triggers == 0
    info = home.hub.registry.info(morning)
    assert info is not None
    assert (info.name, info.guests) == ("Mornings", True)

    await home.delete(morning)
    assert home.hub.registry.state(morning) is None
    with pytest.raises(NotFound):
        await home.run(morning)


async def test_names_give_distinct_ids(home: Home) -> None:
    steps = [write("notes.shopping", "x")]
    first = await home.save(name="Lights off!", steps=steps)
    second = await home.save(name="Lights off", steps=steps)
    greek = await home.save(name="Φώτα", steps=steps)

    assert (first, second, greek) == (
        "automation.lights_off",
        "automation.lights_off_2",
        "automation.automation_1",
    )


@pytest.mark.parametrize(
    ("args", "problem"),
    [
        ({"steps": [{"target": "notes.diary", "op": "notes.note.erase"}]}, "no such operation"),
        ({"steps": [{"target": "notes.diary", "op": "notes.note.write"}]}, "text"),
        ({"steps": [write("notes.nothing", "x")]}, "notes.nothing"),
        ({"steps": [write("ghost.diary", "x")]}, "ghost.diary"),
        ({"steps": [{"target": "safe", "op": "safe.open"}]}, "asks a person"),
        ({"steps": [{"target": "safe", "op": "safe.pair"}]}, "setup action"),
        ({"steps": [{"target": "safe", "op": "safe.forget"}]}, "not offered"),
        ({"steps": [{"target": "connections", "op": "connections.remove"}]}, "no such operation"),
        ({"steps": [{"target": "automation", "op": "notes.ping"}]}, "cannot target"),
        (
            {
                "steps": [{"delay": 1}],
                "triggers": [{"kind": "event", "entity": "notes.ghost", "event": "notes.pressed"}],
            },
            "no entity 'notes.ghost'",
        ),
        (
            {
                "steps": [{"delay": 1}],
                "triggers": [{"kind": "event", "entity": "notes.diary", "event": "safe.opened"}],
            },
            "emits no event 'safe.opened'",
        ),
        (
            {
                "steps": [{"delay": 1}],
                "triggers": [
                    {
                        "kind": "event",
                        "entity": "notes.diary",
                        "event": "notes.pressed",
                        "match": {"times.count": 1},
                    }
                ],
            },
            "no field 'times.count'",
        ),
        ({"steps": [{"delay": 1}], "automation": "automation.nothing"}, "nothing"),
        (
            {"steps": [{"delay": 1}], "conditions": [{"kind": "sun", "sun": "up"}]},
            "need a trigger",
        ),
    ],
)
async def test_saving_refuses_what_cannot_run(
    tmp_path: Path, args: dict[str, Any], problem: str
) -> None:
    async with serve(tmp_path, plugins=[SAFE], latitude=37.98, longitude=23.73) as home:
        await home.hub.supervisor.add("safe", {})
        await home.hub.until_status("safe", "running")

        with pytest.raises((InvalidArguments, NotFound), match=problem):
            await home.save(name="Bad", **args)
        assert home.hub.registry.state("automation.bad") is None


async def test_saving_and_deleting_need_a_person(home: Home) -> None:
    with pytest.raises(ConfirmationRequired):
        await home.hub.call("automation", "automation.save", {"name": "x", "steps": [DELAY]})
    scene = await home.save(name="Kept", steps=[DELAY])
    with pytest.raises(ConfirmationRequired):
        await home.hub.call(scene, "automation.automation.delete")
    assert home.hub.registry.state(scene) is not None


@pytest.mark.parametrize(
    ("args", "problem"),
    [
        ({"steps": [{"delay": 601}]}, "delay"),
        ({"steps": [{"delay": 600}] * 4}, "add up"),
        ({"steps": []}, "steps"),
        ({"steps": [{"op": "notes.ping", "args": NO_ARGS}]}, "target"),
        ({"steps": [{"delay": 1}], "triggers": [{"kind": "time", "at": "25:00"}]}, "at"),
        (
            {"steps": [{"delay": 1}], "triggers": [MORNING], "conditions": [{"kind": "time"}]},
            "fewer days",
        ),
        (
            {
                "steps": [{"delay": 1}],
                "triggers": [{"kind": "event", "entity": "notes.diary", "event": "notes.pressed"}]
                * 11,
            },
            "triggers",
        ),
    ],
)
async def test_saving_refuses_a_shape_that_does_not_parse(
    home: Home, args: dict[str, Any], problem: str
) -> None:
    with pytest.raises(InvalidArguments, match=problem):
        await home.save(name="Bad", **args)
    assert home.hub.registry.state("automation.bad") is None


async def test_saving_gives_a_step_s_issues_at_its_place(home: Home) -> None:
    steps = [{"delay": 1}, {"target": "notes.diary", "op": "notes.note.write"}]
    with pytest.raises(InvalidArguments) as refused:
        await home.save(name="Bad", steps=steps)

    assert str(refused.value) == "step 2: notes.note.write: text: Field required"
    assert [(i.loc, i.type) for i in refused.value.issues] == [
        (("steps", 1, "args", "text"), "missing")
    ]


async def test_sun_needs_the_home_s_location(tmp_path: Path) -> None:
    async with serve(tmp_path) as home:
        sunrise = {"kind": "sun", "event": "sunrise"}
        with pytest.raises(InvalidArguments, match="latitude and longitude"):
            await home.save(name="Dawn", triggers=[sunrise], steps=[{"delay": 1}])


async def test_a_step_on_a_stopped_connection_s_entity_saves_and_fails_its_run(
    home: Home,
) -> None:
    await home.set_enabled("notes", False)

    scene = await home.save(name="Diary", steps=[write("notes.diary", "x"), {"delay": 0.01}])
    done = await home.run(scene)

    assert done.outcome == "failed"
    assert done.steps[0].error is not None
    assert "not running" in done.steps[0].error
    assert home.value(scene).last_error == done.steps[0].error


async def test_some_steps_failing_is_partial(home: Home) -> None:
    await home.call("notes", "notes.add_note", local_id="extra")
    scene = await home.save(
        name="Mixed", steps=[write("notes.shopping", "x"), write("notes.extra", "y")]
    )
    # `extra` was added by an operation, so the next run of the connection does not have it.
    await home.set_enabled("notes", False)
    await home.set_enabled("notes", True)

    done = await home.run(scene)

    assert done.outcome == "partial"
    assert [s.ok for s in done.steps] == [True, False]
    assert home.value(scene).last_outcome == "partial"


async def test_an_automation_runs_a_scene(home: Home) -> None:
    scene = await home.save(name="Popcorn", steps=[write("notes.shopping", "popcorn")])
    outer = await home.save(
        name="Evening",
        triggers=[{"kind": "time", "at": "20:00"}],
        steps=[{"target": scene, "op": "automation.automation.run", "args": NO_ARGS}],
    )

    assert (await home.run(outer)).outcome == "ok"
    assert home.note("notes.shopping") == "popcorn"
    assert home.value(scene).last_outcome == "ok"


async def test_an_automation_cannot_run_itself(home: Home) -> None:
    loop = await home.save(name="Loop", steps=[{"delay": 0.01}])
    await home.save(
        name="Loop",
        automation=loop,
        steps=[{"target": loop, "op": "automation.automation.run", "args": NO_ARGS}],
    )

    done = await home.run(loop)

    assert done.outcome == "failed"
    assert done.steps[0].error == "Loop is already running"


async def test_guests_run_scenes_only(home: Home) -> None:
    scene = await home.save(name="Movie", steps=[write("notes.shopping", "film")])
    timed = await home.save(name="Timed", triggers=[MORNING], steps=[write("notes.shopping", "x")])

    assert (await home.run(scene, GUEST)).outcome == "ok"
    with pytest.raises(PermissionDenied):
        await home.run(timed, GUEST)
    with pytest.raises(PermissionDenied):
        await home.hub.call(timed, "automation.automation.enable", {"enabled": False}, GUEST)


async def test_runs_older_than_keep_days_are_dropped(home: Home) -> None:
    scene = await home.save(name="Tick", steps=[{"delay": 0.01}])
    other = await home.save(name="Tock", steps=[{"delay": 0.01}])
    start = home.clock.now

    first = await home.run(scene)
    home.clock.now = start + DAY
    second = await home.run(scene)
    home.clock.now = start + 2.5 * DAY
    third = await home.run(other)

    assert await home.runs(other) == [third]
    kept = await home.runs(scene)
    assert [r.id for r in kept] == [second.id]
    assert first.id != second.id
    assert kept[0].steps == second.steps
    assert kept[0].automation == scene


async def test_automations_and_their_last_runs_come_back_after_a_restart(
    tmp_path: Path,
) -> None:
    async with serve(tmp_path) as home:
        scene = await home.save(name="Movie", steps=[write("notes.shopping", "film")])
        timed = await home.save(
            name="Timed",
            enabled=False,
            triggers=[MORNING],
            steps=[write("notes.shopping", "x")],
        )
        await home.run(scene)
        before = (home.value(scene), home.value(timed))

    async with serve(tmp_path) as home:
        assert (home.value(scene), home.value(timed)) == before
        assert await home.run(scene, GUEST)
        assert len(await home.runs(scene)) == 2


async def test_runs_left_by_a_deleted_automation_are_not_a_new_one_s(tmp_path: Path) -> None:
    async with serve(tmp_path) as home:
        # A crash between deleting an automation and its runs leaves these.
        orphan = Run(
            id="orphan",
            automation="automation.slow",
            name="Slow",
            cause="by hand",
            started_at=home.clock.now,
            duration=0.0,
            outcome="ok",
            steps=[],
        )
        runs = home.hub.store("automation").collection("runs", Run)
        await runs.put(orphan.id, orphan, group="slow", at=orphan.started_at)

        slow = await home.save(name="Slow", steps=[{"delay": 0.01}])

        assert slow == "automation.slow"
        assert await home.runs(slow) == []
        assert home.value(slow).last_run is None


async def test_a_run_of_an_automation_is_refused_while_it_runs(home: Home) -> None:
    slow = await home.save(name="Slow", steps=[{"delay": 0.3}])
    first = asyncio.create_task(home.run(slow))
    await until(lambda: home.value(slow).running)

    with pytest.raises(OperationFailed, match="already running"):
        await home.run(slow)
    assert (await first).outcome == "ok"
    assert not home.value(slow).running


async def test_a_run_that_lasts_too_long_fails_its_remaining_steps(tmp_path: Path) -> None:
    async with serve(tmp_path, run_seconds=0.2) as home:
        slow = await home.save(
            name="Slow",
            steps=[write("notes.shopping", "x"), {"delay": 1}, write("notes.diary", "y")],
        )

        done = await home.run(slow)

        assert [s.ok for s in done.steps] == [True, False, False]
        assert done.outcome == "partial"
        assert "took over" in (done.error or "")
        assert await home.runs(slow) == [done]
        assert home.note("notes.diary") == "secret"


async def test_an_edit_keeps_enabled_unless_given(home: Home) -> None:
    timed = await home.save(name="Timed", triggers=[MORNING], steps=[{"delay": 1}])
    await home.enable(timed, False)

    await home.save(name="Timed", automation=timed, triggers=[MORNING], steps=[{"delay": 2}])
    assert not home.value(timed).enabled
    await home.save(name="Timed", automation=timed, enabled=True, steps=[{"delay": 2}])
    assert home.value(timed).enabled


async def test_a_run_is_kept_when_its_automation_changes_meanwhile(home: Home) -> None:
    slow = await home.save(name="Slow", triggers=[MORNING], steps=[{"delay": 0.3}])
    first = asyncio.create_task(home.run(slow))
    await until(lambda: home.value(slow).running)
    await home.enable(slow, False)

    done = await first

    assert await home.runs(slow) == [done]
    assert home.value(slow).last_run == done.started_at


async def test_a_run_by_hand_ends_when_the_connection_restarts(home: Home) -> None:
    slow = await home.save(name="Slow", steps=[{"delay": 5}, write("notes.shopping", "late")])
    first = asyncio.create_task(home.run(slow))
    await until(lambda: home.value(slow).running)

    await home.hub.supervisor.change("automation", {})
    await home.hub.until_status("automation", "running")

    with pytest.raises(ConnectionUnavailable, match="automation"):
        await first
    # The restarted connection does not find it running, and no step of the old run goes on.
    assert not home.value(slow).running
    assert await home.runs(slow) == []
    assert home.note("notes.shopping") == "milk"


async def test_a_run_outlived_by_a_delete_is_not_kept(home: Home) -> None:
    slow = await home.save(name="Slow", steps=[{"delay": 0.3}])
    first = asyncio.create_task(home.run(slow))
    await until(lambda: home.value(slow).running)
    await home.delete(slow)
    again = await home.save(name="Slow", steps=[{"delay": 0.01}])
    assert again == slow

    second = await home.run(again)
    await first

    assert await home.runs(again) == [second]
