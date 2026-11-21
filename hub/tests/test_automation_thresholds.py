"""State triggers with a line (`above`, `below`) and fields as dotted paths (§6.1), on a
double of a weather forecast with nested data."""

from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any

import pytest
from live import NOTES, Running, serve
from pydantic import BaseModel, Field
from shelter.config import Config
from shelter_core import Connection, EntityType, InvalidArguments, Plugin, Settings, action
from test_automation_triggers import (
    MONDAY_0729,
    Clock,
    call,
    causes,
    note,
    save,
    ticking,
    until_status,
    value,
    write,
)


class NoSettings(Settings):
    pass


class Now(BaseModel):
    temperature: float = 10


class Day(BaseModel):
    precip_prob: int = 0


class Forecast(EntityType):
    rain_peak_mm: float | None = 0
    current: Now = Now()
    daily: list[Day] = Field(default_factory=lambda: [Day()])


class Weather(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("home", Forecast, "Home").set(Forecast())

    @action("Change the forecast.")
    async def report(
        self, rain: float | None = None, temperature: float = 10, precip_prob: int = 0
    ) -> None:
        forecast = Forecast(
            rain_peak_mm=rain,
            current=Now(temperature=temperature),
            daily=[Day(precip_prob=precip_prob)],
        )
        self.entities["home"].set(forecast)


WEATHER = Plugin("weather", "Weather", Weather, types=[Forecast])


@pytest.fixture
def clock() -> Clock:
    return Clock(MONDAY_0729)


@pytest.fixture
async def home(tmp_path: Path, clock: Clock) -> AsyncGenerator[Running]:
    async with serve(tmp_path, [NOTES, WEATHER, ticking(clock)], Config()) as running:
        await until_status(running, "automation", "running")
        await running.hub.connections.add("weather", {})
        await until_status(running, "weather", "running")
        yield running


async def test_a_number_trigger_fires_when_the_value_crosses_its_line(home: Running) -> None:
    rain = {"kind": "state", "entity": "weather.home", "field": "rain_peak_mm"}
    wet = await save(home, name="Wet", triggers=[{**rain, "above": 4}], steps=[{"delay": 0.01}])
    dry = await save(home, name="Dry", triggers=[{**rain, "below": 2}], steps=[{"delay": 0.01}])
    assert value(home, wet).summary == "when weather.home rain_peak_mm rises above 4: wait 0.01 s"
    assert value(home, dry).summary == "when weather.home rain_peak_mm falls below 2: wait 0.01 s"

    async def report(mm: float | None) -> None:
        await call(home, "weather.report", rain=mm)

    for mm in (3, 5):
        await report(mm)
    assert await causes(home, wet, 1) == ["weather.home rain_peak_mm: 3.0 → 5.0 (above 4)"]
    for mm in (6, 3, 5):  # not on 5 → 6: it fires again once the value has gone back
        await report(mm)
    assert await causes(home, wet, 2) == [
        "weather.home rain_peak_mm: 3.0 → 5.0 (above 4)",
        "weather.home rain_peak_mm: 3.0 → 5.0 (above 4)",
    ]
    for mm in (1, 0.5):
        await report(mm)
    assert await causes(home, dry, 1) == ["weather.home rain_peak_mm: 5.0 → 1.0 (below 2)"]

    # No number counts as below the line, on either side of a change. The runs share the
    # test clock's time, so their order is not kept.
    for mm in (None, 5):
        await report(mm)
    assert "weather.home rain_peak_mm: none → 5.0 (above 4)" in await causes(home, wet, 3)
    await report(None)
    assert "weather.home rain_peak_mm: 5.0 → none (below 2)" in await causes(home, dry, 2)
    assert len(await causes(home, wet, 3)) == 3


async def test_a_trigger_and_a_condition_reach_into_the_value_with_a_path(home: Running) -> None:
    warm = await save(
        home,
        name="Warm and wet",
        triggers=[
            {"kind": "state", "entity": "weather.home", "field": "current.temperature", "above": 20}
        ],
        conditions=[
            {
                "kind": "state",
                "entity": "weather.home",
                "field": "daily.0.precip_prob",
                "op": "above",
                "value": 50,
            }
        ],
        steps=[write("notes.shopping", "{new.current.temperature} °C")],
    )

    await call(home, "weather.report", temperature=25, precip_prob=10)  # the condition fails
    await call(home, "weather.report", temperature=15, precip_prob=60)
    await call(home, "weather.report", temperature=25, precip_prob=60)

    assert await causes(home, warm, 1) == [
        "weather.home current.temperature: 15.0 → 25.0 (above 20)"
    ]
    assert note(home, "notes.shopping") == "25.0 °C"


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        ({"to": 5, "above": 4}, "not both kinds"),
        ({"was": 1, "below": 4}, "not both kinds"),
        ({"above": 4, "below": 2}, "not both"),
        ({"field": None, "above": 4}, "need a field"),
        ({"above": float("inf")}, "finite number"),  # JSON would store it as null
        ({"below": True}, "valid number"),
        ({"field": "daily.1.precip_prob"}, "no field 'daily.1.precip_prob'"),
        ({"field": "current.humidity"}, "no field 'current.humidity'"),
        ({"field": "current..temperature"}, "should match pattern"),
    ],
)
async def test_saving_refuses_a_line_with_a_change_and_a_path_the_value_lacks(
    home: Running, change: dict[str, Any], problem: str
) -> None:
    trigger = {"kind": "state", "entity": "weather.home", "field": "rain_peak_mm", **change}
    with pytest.raises(InvalidArguments, match=problem):
        await save(home, name="Bad", triggers=[trigger], steps=[{"delay": 1}])


async def test_saving_refuses_a_condition_on_a_path_the_value_lacks(home: Running) -> None:
    with pytest.raises(
        InvalidArguments, match=r"condition 1: weather.home has no field 'current.wind'"
    ):
        await save(
            home,
            name="Bad",
            triggers=[{"kind": "time", "at": "07:00"}],
            conditions=[
                {"kind": "state", "entity": "weather.home", "field": "current.wind", "value": 1}
            ],
            steps=[{"delay": 1}],
        )
