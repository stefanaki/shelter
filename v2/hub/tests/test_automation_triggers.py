"""Automations firing on their own (§6.1): time and sun triggers on a minute ticker in local
wall time, state triggers, conditions and trigger references (D15). The minutes come from
the test, through the connection's clock seam."""

import asyncio
import contextlib
from collections.abc import AsyncGenerator, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from live import NOTES, WAIT, Note, Running, serve
from pydantic import BaseModel
from shelter.automation import Automations
from shelter.automation.conditions import holds
from shelter.automation.model import SavedAutomation
from shelter.automation.schedule import Schedule
from shelter.automation.sun import Location
from shelter.caller import Caller
from shelter.config import Config
from shelter_core import (
    Connection,
    EntityState,
    EntityType,
    InvalidArguments,
    Plugin,
    Ref,
    Settings,
    action,
)
from shelter_core.automation import Automation

ATHENS = ZoneInfo("Europe/Athens")
HOME = Location(37.98, 23.73)
MONDAY_0729 = datetime(2026, 11, 16, 7, 29, tzinfo=ATHENS)
OWNER = Caller("owner", "test")
WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"]


class Clock:
    """The connection's time; `to` moves it on by a tick and returns once that tick is
    handled."""

    def __init__(self, start: datetime) -> None:
        self.now = start.timestamp()
        self._minutes: asyncio.Queue[float] = asyncio.Queue()
        self._ticking = False

    async def next_minute(self) -> None:
        if self._ticking:
            self._minutes.task_done()
        self.now = await self._minutes.get()
        self._ticking = True

    async def to(self, at: datetime) -> None:
        await self._minutes.put(at.timestamp())
        await self._minutes.join()


def ticking(clock: Clock) -> Plugin:
    class Ticking(Automations):
        tz = ATHENS

        def now(self) -> float:
            return clock.now

        async def next_minute(self) -> None:
            await clock.next_minute()

    return Plugin("automation", "Automations", Ticking, single=True)


# -- doubles of a cluster's alerts and a TV, for the alert toast ----------------------------


class Alert(BaseModel):
    name: str
    summary: str = ""


class Alerts(EntityType):
    alerts: list[Alert]
    latest: Alert | None = None


class Television(EntityType):
    on: bool = True


class NoSettings(Settings):
    pass


class Cluster(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("alerts", Alerts, "Alerts").set(Alerts(alerts=[]))

    @action("Start an alert firing.")
    async def fire(self, name: str, summary: str) -> None:
        alert = Alert(name=name, summary=summary)
        self.entities["alerts"].set(Alerts(alerts=[alert], latest=alert))


TOASTS: list[str] = []


class Tv(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("tv", Television, "TV").set(Television())

    @action("Show a toast.")
    async def toast(self, tv: Ref[Television], message: str) -> None:
        TOASTS.append(message)


CLUSTER = Plugin("k8s", "Kubernetes", Cluster, types=[Alerts])
TV = Plugin("lgtv", "LG TV", Tv, types=[Television])


# -- helpers ------------------------------------------------------------------------------


@contextlib.asynccontextmanager
async def hub(tmp_path: Path, clock: Clock) -> AsyncGenerator[Running]:
    config = Config(
        plugins={"automation": {"latitude": HOME.latitude, "longitude": HOME.longitude}}
    )
    async with serve(tmp_path, [NOTES, CLUSTER, TV, ticking(clock)], config) as running:
        await until_status(running, "automation", "running")
        yield running


@pytest.fixture
def clock() -> Clock:
    return Clock(MONDAY_0729)


@pytest.fixture
async def home(tmp_path: Path, clock: Clock) -> AsyncGenerator[Running]:
    async with hub(tmp_path, clock) as running:
        yield running


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def call(running: Running, op: str, **args: Any) -> Any:
    return await running.hub.operations.run(op, args, OWNER, confirmed=True)


async def save(running: Running, **args: Any) -> str:
    result = await call(running, "automation.save", **args)
    return result["saved"]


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


async def causes(running: Running, automation: str, expected: int) -> list[str]:
    """The causes of its recorded runs, oldest first, once `expected` are recorded and any
    run under way has been recorded too."""

    async def recorded() -> list[str]:
        runs = await call(running, "automation.runs", automation=automation)
        return [r.cause for r in reversed(runs)]

    async with asyncio.timeout(WAIT):
        while len(await recorded()) < expected:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    # Time for a run that should not happen to start and be recorded.
    await asyncio.sleep(0.05)
    await until(lambda: not value(running, automation).running)
    await asyncio.sleep(0.05)
    return await recorded()


def write(note: str, text: str) -> dict[str, Any]:
    return {"op": "notes.write", "args": {"note": note, "text": text}}


def at(year: int, month: int, day: int, hour: int, minute: int) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=ATHENS)


# -- time and sun -------------------------------------------------------------------------


async def test_the_morning_automation_runs_at_its_minute_on_its_days_once(
    home: Running, clock: Clock
) -> None:
    morning = await save(
        home,
        name="Morning",
        triggers=[{"kind": "time", "at": "07:30", "days": WEEKDAYS}],
        steps=[write("notes.shopping", "coffee")],
    )
    assert value(home, morning).next_run == at(2026, 11, 16, 7, 30).timestamp()

    await clock.to(at(2026, 11, 16, 7, 30))

    assert await causes(home, morning, 1) == ["time 07:30"]
    assert note(home, "notes.shopping") == "coffee"
    assert value(home, morning).last_outcome == "ok"
    assert value(home, morning).next_run == at(2026, 11, 17, 7, 30).timestamp()

    await clock.to(at(2026, 11, 16, 7, 30))  # the same minute again
    await clock.to(at(2026, 11, 21, 7, 29))
    await clock.to(at(2026, 11, 21, 7, 30))  # a Saturday
    assert await causes(home, morning, 1) == ["time 07:30"]
    assert value(home, morning).next_run == at(2026, 11, 23, 7, 30).timestamp()


async def test_a_late_tick_catches_up_a_few_minutes_but_a_long_gap_is_not_replayed(
    home: Running, clock: Clock
) -> None:
    morning = await save(
        home,
        name="Morning",
        triggers=[{"kind": "time", "at": "07:30"}],
        steps=[write("notes.shopping", "coffee")],
    )

    await clock.to(at(2026, 11, 16, 7, 32))  # 07:30 was in a 3-minute gap
    assert await causes(home, morning, 1) == ["time 07:30"]

    await clock.to(at(2026, 11, 17, 8, 15))  # asleep through Tuesday's 07:30
    assert await causes(home, morning, 1) == ["time 07:30"]


async def test_a_switched_off_automation_does_not_fire(home: Running, clock: Clock) -> None:
    morning = await save(
        home,
        name="Morning",
        enabled=False,
        triggers=[{"kind": "time", "at": "07:30"}],
        steps=[write("notes.shopping", "coffee")],
    )
    assert value(home, morning).next_run is None

    await clock.to(at(2026, 11, 16, 7, 30))

    assert await causes(home, morning, 0) == []


async def test_a_wall_time_repeated_when_dst_ends_fires_once(tmp_path: Path) -> None:
    # 2026-10-25, Athens: 04:00 EEST becomes 03:00 EET, so 03:30 happens twice.
    minute = datetime(2026, 10, 24, 23, 0, tzinfo=UTC)
    clock = Clock(minute)
    async with hub(tmp_path, clock) as home:
        await _repeated(home, clock, minute)


async def _repeated(home: Running, clock: Clock, minute: datetime) -> None:
    night = await save(
        home,
        name="Night",
        triggers=[{"kind": "time", "at": "03:30"}],
        steps=[{"delay": 0.01}],
    )
    assert value(home, night).next_run == at(2026, 10, 25, 3, 30).timestamp()

    for _ in range(4 * 60):
        minute += timedelta(minutes=1)
        await clock.to(minute)
        await until(lambda: not value(home, night).running)

    assert await causes(home, night, 1) == ["time 03:30"]
    assert value(home, night).next_run == at(2026, 10, 26, 3, 30).timestamp()


async def test_a_wall_time_skipped_when_dst_starts_does_not_fire(tmp_path: Path) -> None:
    # 2026-03-29, Athens: 03:00 EET becomes 04:00 EEST, so there is no 03:30.
    clock = Clock(at(2026, 3, 28, 12, 0))
    async with hub(tmp_path, clock) as home:
        await _skipped(home, clock)


async def _skipped(home: Running, clock: Clock) -> None:
    night = await save(
        home,
        name="Night",
        triggers=[{"kind": "time", "at": "03:30"}],
        steps=[{"delay": 0.01}],
    )
    assert value(home, night).next_run == at(2026, 3, 30, 3, 30).timestamp()

    await clock.to(datetime(2026, 3, 29, 0, 0, tzinfo=UTC))  # 02:00 EET
    minute = datetime(2026, 3, 29, 0, 0, tzinfo=UTC)
    for _ in range(2 * 60):
        minute += timedelta(minutes=1)
        await clock.to(minute)
        await until(lambda: not value(home, night).running)

    assert await causes(home, night, 0) == []


async def test_a_sun_trigger_fires_at_sunset_with_its_offset(home: Running, clock: Clock) -> None:
    dusk = await save(
        home,
        name="Dusk",
        triggers=[{"kind": "sun", "event": "sunset", "offset": -10}],
        steps=[write("notes.shopping", "lights")],
    )
    next_run = value(home, dusk).next_run
    assert next_run is not None
    when = datetime.fromtimestamp(next_run, ATHENS)
    assert (when.date(), when.hour) == (MONDAY_0729.date(), 17)  # Athens, mid November
    assert abs(when.minute - 2) <= 2  # sunset is about 17:12

    await clock.to(when - timedelta(minutes=1))
    await clock.to(when)

    assert [c.split(" (")[0] for c in await causes(home, dusk, 1)] == ["sunset -10 min"]


# -- state triggers -----------------------------------------------------------------------


async def test_a_state_trigger_fires_on_a_change_of_its_field(home: Running) -> None:
    diary = await save(
        home,
        name="Diary",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text", "to": "dear"}],
        steps=[write("notes.shopping", "{entity} was {old.text}, now {new.text}")],
    )

    await call(home, "notes.write", note="notes.diary", text="other")  # not `to`
    await call(home, "notes.write", note="notes.diary", text="dear")

    assert await causes(home, diary, 1) == ["notes.diary text: other → dear"]
    assert note(home, "notes.shopping") == "notes.diary was other, now dear"


async def test_a_state_trigger_ignores_an_outage(home: Running) -> None:
    anything = await save(
        home,
        name="Anything",
        triggers=[{"kind": "state", "entity": "notes.diary"}],
        steps=[{"delay": 0.01}],
    )

    await home.hub.connections.set_enabled("notes", False)
    await until_status(home, "notes", "stopped")
    await home.hub.connections.set_enabled("notes", True)
    await until_status(home, "notes", "running")
    assert await causes(home, anything, 0) == []

    await call(home, "notes.write", note="notes.diary", text="x")
    assert await causes(home, anything, 1) == ["notes.diary changed"]


async def test_an_automation_still_running_skips_its_next_firing(home: Running) -> None:
    slow = await save(
        home,
        name="Slow",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text"}],
        steps=[{"delay": 0.3}],
    )

    await call(home, "notes.write", note="notes.diary", text="a")
    await until(lambda: value(home, slow).running)
    await call(home, "notes.write", note="notes.diary", text="b")
    await call(home, "notes.burst", note="notes.diary", times=2)

    assert await causes(home, slow, 1) == ["notes.diary text: secret → a"]


async def test_the_k8s_alert_toast_says_what_fired(home: Running) -> None:
    for plugin in ("k8s", "lgtv"):
        await home.hub.connections.add(plugin, {})
        await until_status(home, plugin, "running")
    toast = await save(
        home,
        name="Alert toast",
        triggers=[{"kind": "state", "entity": "k8s.alerts", "field": "latest"}],
        steps=[
            {
                "op": "lgtv.toast",
                "args": {"tv": "lgtv.tv", "message": "⚠ {new.latest.name}: {new.alerts.0.summary}"},
            }
        ],
    )
    TOASTS.clear()

    await call(home, "k8s.fire", name="DiskFull", summary="node-1 is at 95%")

    assert len(await causes(home, toast, 1)) == 1
    assert TOASTS == ["⚠ DiskFull: node-1 is at 95%"]


async def test_a_run_by_hand_leaves_references_empty(home: Running) -> None:
    diary = await save(
        home,
        name="Diary",
        triggers=[{"kind": "state", "entity": "notes.diary"}],
        steps=[write("notes.shopping", "[{new.text}] {other}")],
    )

    await call(home, "automation.run", automation=diary)

    assert note(home, "notes.shopping") == "[] {other}"


# -- conditions ---------------------------------------------------------------------------


async def test_a_trigger_runs_only_while_its_conditions_hold(home: Running) -> None:
    guarded = await save(
        home,
        name="Guarded",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text"}],
        conditions=[
            {"kind": "state", "entity": "notes.shopping", "field": "text", "value": "go"},
            {"kind": "time", "after": "07:00", "before": "08:00"},
        ],
        steps=[{"delay": 0.01}],
    )

    await call(home, "notes.write", note="notes.diary", text="a")
    await call(home, "notes.write", note="notes.shopping", text="go")
    await call(home, "notes.write", note="notes.diary", text="b")

    assert await causes(home, guarded, 1) == ["notes.diary text: a → b"]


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


class Strip(EntityType):
    on: bool
    brightness: int


def test_conditions() -> None:
    states = {
        "lights.strip": EntityState("lights.strip", Strip(on=False, brightness=40), "live", 0)
    }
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

    states["lights.strip"] = EntityState(
        "lights.strip", Strip(on=False, brightness=40), "offline", 0
    )
    assert not check(noon, **strip, field="on", value=False)


# -- saving -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("trigger", "problem"),
    [
        ({"kind": "state", "entity": "notes.nothing"}, "trigger 1: no entity"),
        ({"kind": "state", "entity": "notes.diary", "field": "colour"}, "no field 'colour'"),
    ],
)
async def test_saving_refuses_a_state_trigger_on_what_does_not_exist(
    home: Running, trigger: dict[str, Any], problem: str
) -> None:
    with pytest.raises(InvalidArguments, match=problem):
        await save(home, name="Bad", triggers=[trigger], steps=[{"delay": 1}])


async def test_saving_refuses_a_condition_on_an_unknown_entity(home: Running) -> None:
    with pytest.raises(InvalidArguments, match="condition 1: no entity"):
        await save(
            home,
            name="Bad",
            triggers=[{"kind": "time", "at": "07:00"}],
            conditions=[{"kind": "state", "entity": "ghost.lamp", "field": "on", "value": True}],
            steps=[{"delay": 1}],
        )


async def test_a_trigger_on_a_stopped_connection_s_entity_saves(home: Running) -> None:
    await home.hub.connections.set_enabled("notes", False)
    await until_status(home, "notes", "stopped")

    saved = await save(
        home,
        name="Diary",
        triggers=[{"kind": "state", "entity": "notes.diary", "field": "text"}],
        conditions=[{"kind": "state", "entity": "notes.shopping", "field": "text", "value": "x"}],
        steps=[{"delay": 1}],
    )

    assert value(home, saved).triggers == 1
