import asyncio
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from automation_home import Clock, Home, serve, until
from pydantic import BaseModel, JsonValue
from shelter_automation.conditions import holds
from shelter_automation.model import SavedAutomation
from shelter_automation.runs import Run
from shelter_automation.schedule import Schedule
from shelter_automation.sun import Location
from shelter_core import (
    Connection,
    Entity,
    EntityState,
    Event,
    InvalidArguments,
    Plugin,
    Settings,
    State,
    action,
)

ATHENS = ZoneInfo("Europe/Athens")
HOME = Location(37.98, 23.73)
MONDAY_0729 = datetime(2026, 11, 16, 7, 29, tzinfo=ATHENS)
WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"]


# -- doubles of a cluster's alerts and a TV, for the alert toast ----------------------------


class Alert(BaseModel):
    name: str
    summary: str = ""


class AlertsState(State):
    alerts: list[Alert]
    latest: Alert | None = None


class Alerts(Entity[AlertsState], package="k8s"):
    pass


class TelevisionState(State):
    on: bool = True


TOASTS: list[str] = []


class Television(Entity[TelevisionState], package="lgtv"):
    @action("Show a toast.")
    async def toast(self, message: str) -> None:
        TOASTS.append(message)


class NoSettings(Settings):
    pass


class Cluster(Connection[NoSettings]):
    async def start(self) -> None:
        self.add(Alerts("alerts", name="Alerts")).state = AlertsState(alerts=[])

    @action("Start an alert firing.")
    async def fire(self, name: str, summary: str) -> None:
        alert = Alert(name=name, summary=summary)
        self.entities["alerts"].state = AlertsState(alerts=[alert], latest=alert)


class Tv(Connection[NoSettings]):
    async def start(self) -> None:
        self.add(Television("tv", name="TV")).state = TelevisionState()


# -- a doorbell, whose event has a nested model, a list, an optional and an open field ------


class Visitor(BaseModel):
    name: str


class Rang(Event, package="door"):
    visitor: Visitor
    tags: list[str]
    note: str | None = None
    extra: JsonValue = None


class BellState(State):
    ringing: bool = False


class Bell(Entity[BellState], package="door", events=[Rang]):
    pass


class Door(Connection[NoSettings]):
    async def start(self) -> None:
        self.add(Bell("bell", name="Bell")).state = BellState()


CLUSTER = Plugin("k8s", "Kubernetes", Cluster, types=[Alerts])
TV = Plugin("lgtv", "LG TV", Tv, types=[Television])
DOOR = Plugin("door", "Door", Door, types=[Bell])


# -- helpers ------------------------------------------------------------------------------


@pytest.fixture
def clock() -> Clock:
    return Clock(MONDAY_0729.timestamp())


@pytest.fixture
async def home(tmp_path: Path, clock: Clock) -> AsyncGenerator[Home]:
    async with serve(
        tmp_path,
        clock=clock,
        tz=ATHENS,
        plugins=[CLUSTER, TV, DOOR],
        latitude=HOME.latitude,
        longitude=HOME.longitude,
    ) as running:
        yield running


def write(note: str, text: str) -> dict[str, Any]:
    return {"target": note, "op": "notes.note.write", "args": {"text": text}}


def at(year: int, month: int, day: int, hour: int, minute: int) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=ATHENS)


# -- time and sun -------------------------------------------------------------------------


async def test_the_morning_automation_runs_at_its_minute_on_its_days_once(
    home: Home, clock: Clock
) -> None:
    morning = await home.save(
        name="Morning",
        triggers=[{"kind": "time", "at": "07:30", "days": WEEKDAYS}],
        steps=[write("notes.shopping", "coffee")],
    )
    assert home.value(morning).next_run == at(2026, 11, 16, 7, 30).timestamp()

    await clock.to(at(2026, 11, 16, 7, 30))

    assert await home.causes(morning, 1) == ["time 07:30"]
    assert home.note("notes.shopping") == "coffee"
    assert home.value(morning).last_outcome == "ok"
    assert home.value(morning).next_run == at(2026, 11, 17, 7, 30).timestamp()

    await clock.to(at(2026, 11, 16, 7, 30))  # the same minute again
    await clock.to(at(2026, 11, 21, 7, 29))
    await clock.to(at(2026, 11, 21, 7, 30))  # a Saturday
    assert await home.causes(morning, 1) == ["time 07:30"]
    assert home.value(morning).next_run == at(2026, 11, 23, 7, 30).timestamp()


async def test_a_late_tick_catches_up_a_few_minutes_but_a_long_gap_is_not_replayed(
    home: Home, clock: Clock
) -> None:
    morning = await home.save(
        name="Morning",
        triggers=[{"kind": "time", "at": "07:30"}],
        steps=[write("notes.shopping", "coffee")],
    )

    await clock.to(at(2026, 11, 16, 7, 32))  # 07:30 was in a 3-minute gap
    assert await home.causes(morning, 1) == ["time 07:30"]

    await clock.to(at(2026, 11, 17, 8, 15))  # asleep through Tuesday's 07:30
    assert await home.causes(morning, 1) == ["time 07:30"]


async def test_a_switched_off_automation_does_not_fire(home: Home, clock: Clock) -> None:
    morning = await home.save(
        name="Morning",
        enabled=False,
        triggers=[{"kind": "time", "at": "07:30"}],
        steps=[write("notes.shopping", "coffee")],
    )
    assert home.value(morning).next_run is None

    await clock.to(at(2026, 11, 16, 7, 30))

    assert await home.causes(morning, 0) == []


async def test_a_wall_time_repeated_when_dst_ends_fires_once(tmp_path: Path) -> None:
    # 2026-10-25, Athens: 04:00 EEST becomes 03:00 EET, so 03:30 happens twice.
    minute = datetime(2026, 10, 24, 23, 0, tzinfo=UTC)
    clock = Clock(minute.timestamp())
    async with serve(tmp_path, clock=clock, tz=ATHENS) as home:
        night = await home.save(
            name="Night",
            triggers=[{"kind": "time", "at": "03:30"}],
            steps=[{"delay": 0.01}],
        )
        assert home.value(night).next_run == at(2026, 10, 25, 3, 30).timestamp()

        for _ in range(4 * 60):
            minute += timedelta(minutes=1)
            await clock.to(minute)
            await until(lambda: not home.value(night).running)

        assert await home.causes(night, 1) == ["time 03:30"]
        assert home.value(night).next_run == at(2026, 10, 26, 3, 30).timestamp()


async def test_a_wall_time_skipped_when_dst_starts_does_not_fire(tmp_path: Path) -> None:
    # 2026-03-29, Athens: 03:00 EET becomes 04:00 EEST, so there is no 03:30.
    clock = Clock(at(2026, 3, 28, 12, 0).timestamp())
    async with serve(tmp_path, clock=clock, tz=ATHENS) as home:
        night = await home.save(
            name="Night",
            triggers=[{"kind": "time", "at": "03:30"}],
            steps=[{"delay": 0.01}],
        )
        assert home.value(night).next_run == at(2026, 3, 30, 3, 30).timestamp()

        minute = datetime(2026, 3, 29, 0, 0, tzinfo=UTC)  # 02:00 EET
        await clock.to(minute)
        for _ in range(2 * 60):
            minute += timedelta(minutes=1)
            await clock.to(minute)
            await until(lambda: not home.value(night).running)

        assert await home.causes(night, 0) == []


async def test_a_sun_trigger_fires_at_sunset_with_its_offset(home: Home, clock: Clock) -> None:
    dusk = await home.save(
        name="Dusk",
        triggers=[{"kind": "sun", "event": "sunset", "offset": -10}],
        steps=[write("notes.shopping", "lights")],
    )
    next_run = home.value(dusk).next_run
    assert next_run is not None
    when = datetime.fromtimestamp(next_run, ATHENS)
    assert (when.date(), when.hour) == (MONDAY_0729.date(), 17)  # Athens, mid November
    assert abs(when.minute - 2) <= 2  # sunset is about 17:12

    await clock.to(when - timedelta(minutes=1))
    await clock.to(when)

    assert [c.split(" (")[0] for c in await home.causes(dusk, 1)] == ["sunset -10 min"]


# -- state triggers -----------------------------------------------------------------------


async def test_a_state_trigger_fires_on_a_change_of_its_field(home: Home) -> None:
    diary = await home.save(
        name="Diary",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text", "to": "dear"}],
        steps=[write("notes.shopping", "{entity} was {old.text}, now {new.text}")],
    )

    await home.call("notes.diary", "notes.note.write", text="other")  # not `to`
    await home.call("notes.diary", "notes.note.write", text="dear")

    assert await home.causes(diary, 1) == ["notes.diary text: other → dear"]
    assert home.note("notes.shopping") == "notes.diary was other, now dear"


async def test_a_state_trigger_ignores_an_outage(home: Home) -> None:
    anything = await home.save(
        name="Anything",
        triggers=[{"kind": "state", "entity": "notes.diary"}],
        steps=[{"delay": 0.01}],
    )

    await home.set_enabled("notes", False)
    await home.set_enabled("notes", True)
    assert await home.causes(anything, 0) == []

    await home.call("notes.diary", "notes.note.write", text="x")
    assert await home.causes(anything, 1) == ["notes.diary changed"]


async def test_an_automation_still_running_skips_its_next_firing(home: Home) -> None:
    slow = await home.save(
        name="Slow",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text"}],
        steps=[{"delay": 0.3}],
    )

    await home.call("notes.diary", "notes.note.write", text="a")
    await until(lambda: home.value(slow).running)
    await home.call("notes.diary", "notes.note.write", text="b")
    await home.call("notes.diary", "notes.note.burst", times=2)

    assert await home.causes(slow, 1) == ["notes.diary text: secret → a"]


async def test_the_k8s_alert_toast_says_what_fired(home: Home) -> None:
    for plugin in ("k8s", "lgtv"):
        await home.hub.supervisor.add(plugin, {})
        await home.hub.until_status(plugin, "running")
    toast = await home.save(
        name="Alert toast",
        triggers=[{"kind": "state", "entity": "k8s.alerts", "field": "latest"}],
        steps=[
            {
                "target": "lgtv.tv",
                "op": "lgtv.television.toast",
                "args": {"message": "⚠ {new.latest.name}: {new.alerts.0.summary}"},
            }
        ],
    )
    TOASTS.clear()

    await home.call("k8s", "k8s.fire", name="DiskFull", summary="node-1 is at 95%")

    assert len(await home.causes(toast, 1)) == 1
    assert TOASTS == ["⚠ DiskFull: node-1 is at 95%"]


async def test_a_run_by_hand_leaves_references_empty(home: Home) -> None:
    diary = await home.save(
        name="Diary",
        triggers=[{"kind": "state", "entity": "notes.diary"}],
        steps=[write("notes.shopping", "[{new.text}] {other}")],
    )

    await home.run(diary)

    assert home.note("notes.shopping") == "[] {other}"


# -- event triggers -----------------------------------------------------------------------


async def test_an_emitted_event_fires_an_automation(home: Home) -> None:
    pressed = await home.save(
        name="Pressed",
        triggers=[
            {
                "kind": "event",
                "entity": "notes.diary",
                "event": "notes.pressed",
                "match": {"times": 2},
            }
        ],
        steps=[write("notes.shopping", "{entity} pressed {event.times} times")],
    )
    assert home.value(pressed).summary == (
        "when notes.diary emits notes.pressed with times=2: "
        "notes.note.write notes.shopping text={entity} pressed {event.times} times"
    )

    await home.call("notes.diary", "notes.note.press", times=1)  # no match
    await home.call("notes.shopping", "notes.note.press", times=2)  # another entity
    await home.call("notes.diary", "notes.note.press", times=2)

    assert await home.causes(pressed, 1) == ["notes.diary emitted notes.pressed"]
    assert home.note("notes.shopping") == "notes.diary pressed 2 times"


async def test_an_event_trigger_without_matches_fires_on_every_event(home: Home) -> None:
    pressed = await home.save(
        name="Pressed",
        triggers=[{"kind": "event", "entity": "notes.diary", "event": "notes.pressed"}],
        steps=[{"delay": 0.01}],
    )

    await home.call("notes.diary", "notes.note.press", times=1)
    assert await home.causes(pressed, 1) == ["notes.diary emitted notes.pressed"]
    await home.call("notes.diary", "notes.note.press", times=3)
    assert len(await home.causes(pressed, 2)) == 2


async def test_a_burst_of_events_fires_each_time(home: Home) -> None:
    """A remote held down sends a few events a second."""
    pressed = await home.save(
        name="Pressed",
        triggers=[{"kind": "event", "entity": "notes.diary", "event": "notes.pressed"}],
        steps=[write("notes.shopping", "{event.times}")],
    )

    for n in range(1, 41):
        await home.call("notes.diary", "notes.note.press", times=n)
        await written(home, "notes.shopping", str(n))
        await until(lambda: not home.value(pressed).running)


async def test_automations_that_trigger_each_other_stop_firing(home: Home) -> None:
    def pressing(heard: str, pressed: str) -> dict[str, Any]:
        return {
            "triggers": [{"kind": "event", "entity": heard, "event": "notes.pressed"}],
            "steps": [{"target": pressed, "op": "notes.note.press", "args": {}}],
        }

    ping = await home.save(name="Ping", **pressing("notes.diary", "notes.shopping"))
    pong = await home.save(name="Pong", **pressing("notes.shopping", "notes.diary"))
    runs = home.hub.store("automation").collection("runs", Run)

    await home.call("notes.diary", "notes.note.press", times=1)

    async def fired(automation: str) -> int:
        return await runs.count(group=automation.removeprefix("automation."))

    async with asyncio.timeout(20):
        while await fired(ping) < 100 or await fired(pong) < 100:  # noqa: ASYNC110
            await asyncio.sleep(0.05)
    await asyncio.sleep(0.2)
    assert (await fired(ping), await fired(pong)) == (100, 100)


async def written(home: Home, note: str, text: str) -> None:
    await until(lambda: home.note(note) == text)


async def test_an_event_trigger_of_another_type_or_switched_off_does_not_fire(
    home: Home,
) -> None:
    other = await home.save(
        name="Other",
        triggers=[{"kind": "event", "entity": "notes.diary", "event": "notes.released"}],
        steps=[{"delay": 0.01}],
    )
    off = await home.save(
        name="Off",
        enabled=False,
        triggers=[{"kind": "event", "entity": "notes.diary", "event": "notes.pressed"}],
        steps=[{"delay": 0.01}],
    )

    await home.call("notes.diary", "notes.note.press", times=1)

    assert await home.causes(other, 0) == []
    assert await home.causes(off, 0) == []


# -- conditions ---------------------------------------------------------------------------


async def test_a_trigger_runs_only_while_its_conditions_hold(home: Home) -> None:
    guarded = await home.save(
        name="Guarded",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text"}],
        conditions=[
            {"kind": "state", "entity": "notes.shopping", "field": "text", "value": "go"},
            {"kind": "time", "after": "07:00", "before": "08:00"},
        ],
        steps=[{"delay": 0.01}],
    )

    await home.call("notes.diary", "notes.note.write", text="a")
    await home.call("notes.shopping", "notes.note.write", text="go")
    await home.call("notes.diary", "notes.note.write", text="b")

    assert await home.causes(guarded, 1) == ["notes.diary text: a → b"]


def condition(**c: Any) -> Any:
    saved = SavedAutomation.model_validate(
        {
            "id": "x",
            "name": "x",
            "triggers": [{"kind": "time", "at": "07:00"}],
            "conditions": [c],
            "steps": [{"delay": 1}],
        }
    )
    return saved.conditions[0]


class StripState(State):
    on: bool
    brightness: int


def test_conditions() -> None:
    states = {"lights.strip": EntityState(StripState(on=False, brightness=40), "live", 0)}
    schedule = Schedule(ATHENS, HOME)

    def check(now: datetime, **c: Any) -> bool:
        return holds(condition(**c), states.get, schedule, now.timestamp())

    monday_night, noon = at(2026, 11, 16, 23, 30), at(2026, 11, 16, 12, 0)
    strip = {"kind": "state", "entity": "lights.strip"}
    assert check(noon, **strip, field="on", value=False)
    assert not check(noon, **strip, field="on", value=0)  # False is not 0
    assert check(noon, **strip, field="on", op="is_not", value=True)
    assert check(noon, **strip, field="brightness", op="above", value=30)
    assert not check(noon, **strip, field="brightness", op="below", value=30)
    assert not check(noon, **strip, field="on", op="above", value=0)  # not a number
    assert not check(noon, kind="state", entity="lights.gone", field="on", value=False)

    assert check(monday_night, kind="time", after="22:00", before="06:00")  # crosses midnight
    assert not check(monday_night, kind="time", after="08:00", before="22:00")
    assert not check(monday_night, kind="time", days=["sat", "sun"])
    assert check(monday_night, kind="sun", sun="down")
    assert check(noon, kind="sun", sun="up")
    assert check(noon, kind="time", before="12:01")

    states["lights.strip"] = EntityState(StripState(on=False, brightness=40), "offline", 0)
    assert not check(noon, **strip, field="on", value=False)


# -- saving -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("trigger", "problem"),
    [
        ({"kind": "state", "entity": "notes.nothing"}, "trigger 1: no entity"),
        ({"kind": "state", "entity": "notes.diary", "field": "colour"}, "no field 'colour'"),
        (
            {"kind": "event", "entity": "notes.nothing", "event": "notes.pressed"},
            "trigger 1: no entity",
        ),
    ],
)
async def test_saving_refuses_a_trigger_on_what_does_not_exist(
    home: Home, trigger: dict[str, Any], problem: str
) -> None:
    with pytest.raises(InvalidArguments, match=problem):
        await home.save(name="Bad", triggers=[trigger], steps=[{"delay": 1}])


@pytest.mark.parametrize(
    ("field", "known"),
    [
        ("visitor.name", True),
        ("tags.0", True),
        ("note", True),
        ("extra", True),
        ("extra.any.path", True),
        ("visitor.age", False),
        ("tags.first", False),
        ("note.text", False),
        ("colour", False),
    ],
)
async def test_an_event_trigger_s_match_names_a_field_of_the_event(
    home: Home, field: str, known: bool
) -> None:
    await home.hub.supervisor.add("door", {})
    await home.hub.until_status("door", "running")
    trigger = {"kind": "event", "entity": "door.bell", "event": "door.rang", "match": {field: 1}}

    if known:
        assert await home.save(name="Rang", triggers=[trigger], steps=[{"delay": 1}])
    else:
        with pytest.raises(InvalidArguments, match=f"no field {field!r}"):
            await home.save(name="Rang", triggers=[trigger], steps=[{"delay": 1}])


async def test_saving_refuses_a_condition_on_an_unknown_entity(home: Home) -> None:
    with pytest.raises(InvalidArguments, match="condition 1: no entity"):
        await home.save(
            name="Bad",
            triggers=[{"kind": "time", "at": "07:00"}],
            conditions=[{"kind": "state", "entity": "ghost.lamp", "field": "on", "value": True}],
            steps=[{"delay": 1}],
        )


async def test_a_trigger_on_a_stopped_connection_s_entity_saves(home: Home) -> None:
    await home.set_enabled("notes", False)

    saved = await home.save(
        name="Diary",
        triggers=[
            {"kind": "state", "entity": "notes.diary", "field": "text"},
            {"kind": "event", "entity": "notes.diary", "event": "notes.pressed"},
        ],
        conditions=[{"kind": "state", "entity": "notes.shopping", "field": "text", "value": "x"}],
        steps=[{"delay": 1}],
    )

    assert home.value(saved).triggers == 2
