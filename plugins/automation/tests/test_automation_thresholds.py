"""State triggers with a line (`above`, `below`) and fields as dotted paths, on a double of a
weather forecast with nested data."""

from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any

import pytest
from automation_home import Home, serve
from pydantic import BaseModel, Field, ValidationError
from shelter_core import Connection, Entity, InvalidArguments, Plugin, Settings, State, action


class NoSettings(Settings):
    pass


class Now(BaseModel):
    temperature: float = 10


class Day(BaseModel):
    precip_prob: int = 0


class ForecastState(State):
    rain_peak_mm: float | None = 0
    current: Now = Now()
    daily: list[Day] = Field(default_factory=lambda: [Day()])


class Forecast(Entity[ForecastState], package="weather"):
    pass


class Weather(Connection[NoSettings]):
    async def start(self) -> None:
        self.add(Forecast("home", name="Home")).state = ForecastState()

    @action("Change the forecast.")
    async def report(
        self, rain: float | None = None, temperature: float = 10, precip_prob: int = 0
    ) -> None:
        self.entities["home"].state = ForecastState(
            rain_peak_mm=rain,
            current=Now(temperature=temperature),
            daily=[Day(precip_prob=precip_prob)],
        )


WEATHER = Plugin("weather", "Weather", Weather, types=[Forecast])


@pytest.fixture
async def home(tmp_path: Path) -> AsyncGenerator[Home]:
    async with serve(tmp_path, plugins=[WEATHER]) as running:
        await running.kernel.supervisor.add("weather", {})
        await running.kernel.until_status("weather", "running")
        yield running


def write(note: str, text: str) -> dict[str, Any]:
    return {"target": note, "op": "notes.note.write", "args": {"text": text}}


async def test_a_number_trigger_fires_when_the_value_crosses_its_line(home: Home) -> None:
    rain = {"kind": "state", "entity": "weather.home", "field": "rain_peak_mm"}
    wet = await home.save(name="Wet", triggers=[{**rain, "above": 4}], steps=[{"delay": 0.01}])
    dry = await home.save(name="Dry", triggers=[{**rain, "below": 2}], steps=[{"delay": 0.01}])
    assert home.value(wet).summary == "when weather.home rain_peak_mm rises above 4: wait 0.01 s"
    assert home.value(dry).summary == "when weather.home rain_peak_mm falls below 2: wait 0.01 s"

    async def report(mm: float | None) -> None:
        await home.call("weather", "weather.report", rain=mm)

    for mm in (3, 5):
        await report(mm)
    assert await home.causes(wet, 1) == ["weather.home rain_peak_mm: 3.0 → 5.0 (above 4)"]
    for mm in (6, 3, 5):  # not on 5 → 6: it fires again once the value has gone back
        await report(mm)
    assert await home.causes(wet, 2) == [
        "weather.home rain_peak_mm: 3.0 → 5.0 (above 4)",
        "weather.home rain_peak_mm: 3.0 → 5.0 (above 4)",
    ]
    for mm in (1, 0.5):
        await report(mm)
    assert await home.causes(dry, 1) == ["weather.home rain_peak_mm: 5.0 → 1.0 (below 2)"]

    # No number counts as below the line, on either side of a change. The runs share the
    # test clock's time, so their order is not kept.
    for mm in (None, 5):
        await report(mm)
    assert "weather.home rain_peak_mm: none → 5.0 (above 4)" in await home.causes(wet, 3)
    await report(None)
    assert "weather.home rain_peak_mm: 5.0 → none (below 2)" in await home.causes(dry, 2)
    assert len(await home.causes(wet, 3)) == 3


async def test_a_trigger_and_a_condition_reach_into_the_value_with_a_path(home: Home) -> None:
    warm = await home.save(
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

    await home.call("weather", "weather.report", temperature=25, precip_prob=10)  # it fails
    await home.call("weather", "weather.report", temperature=15, precip_prob=60)
    await home.call("weather", "weather.report", temperature=25, precip_prob=60)

    assert await home.causes(warm, 1) == [
        "weather.home current.temperature: 15.0 → 25.0 (above 20)"
    ]
    assert home.note("notes.shopping") == "25.0 °C"


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        ({"to": 5, "above": 4}, "not both kinds"),
        ({"was": 1, "below": 4}, "not both kinds"),
        ({"above": 4, "below": 2}, "not both"),
        ({"field": None, "above": 4}, "need a field"),
        ({"above": float("inf")}, "finite number"),  # JSON would store it as null
        ({"below": True}, "valid number"),
        ({"field": "current..temperature"}, "should match pattern"),
    ],
)
async def test_saving_refuses_a_line_with_a_change_and_a_malformed_path(
    home: Home, change: dict[str, Any], problem: str
) -> None:
    trigger = {"kind": "state", "entity": "weather.home", "field": "rain_peak_mm", **change}
    with pytest.raises(ValidationError, match=problem):
        await home.save(name="Bad", triggers=[trigger], steps=[{"delay": 1}])


@pytest.mark.parametrize("field", ["daily.1.precip_prob", "current.humidity"])
async def test_saving_refuses_a_path_the_value_lacks(home: Home, field: str) -> None:
    trigger = {"kind": "state", "entity": "weather.home", "field": field}
    with pytest.raises(InvalidArguments, match=f"no field '{field}'"):
        await home.save(name="Bad", triggers=[trigger], steps=[{"delay": 1}])


async def test_saving_refuses_a_condition_on_a_path_the_value_lacks(home: Home) -> None:
    with pytest.raises(
        InvalidArguments, match=r"condition 1: weather.home has no field 'current.wind'"
    ):
        await home.save(
            name="Bad",
            triggers=[{"kind": "time", "at": "07:00"}],
            conditions=[
                {"kind": "state", "entity": "weather.home", "field": "current.wind", "value": 1}
            ],
            steps=[{"delay": 1}],
        )
