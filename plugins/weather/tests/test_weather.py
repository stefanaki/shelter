"""The weather plugin in a real hub, against a double of Open-Meteo."""

import asyncio
import contextlib
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping
from pathlib import Path
from typing import Any

import httpx
import pytest
from shelter.agent.snapshot import summary
from shelter.caller import Caller
from shelter.config import Config, HubSettings, Paths
from shelter.connections import ConnectionInfo
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter_core import OperationFailed
from shelter_weather import PLUGIN
from shelter_weather.forecast import Forecast, WeatherHour

WAIT = 5.0
# A reply recorded for Corfu on 2026-11-21 at 04:15: showers at 05:00 and 06:00.
CORFU = Path(__file__).with_name("open_meteo_corfu.json")
SETTINGS = {"name": "Athens", "latitude": 37.98, "longitude": 23.73, "timezone": "Europe/Athens"}
GUEST = Caller("guest", "guest phone")

type Handler = Callable[[httpx.Request], httpx.Response]


def open_meteo(
    *,
    temperature: float = 18.4,
    hour: int = 14,
    hours: Mapping[str, Mapping[int, object]] | None = None,
) -> dict[str, Any]:
    """A forecast as Open-Meteo sends it: hourly from midnight, for two days, dry and calm.
    `hours` sets an hourly series' values by hour from the first midnight."""
    times = [f"2026-11-{20 + h // 24}T{h % 24:02d}:00" for h in range(48)]
    days = ["2026-11-20", "2026-11-21"]
    reply: dict[str, Any] = {
        "latitude": 37.98,
        "generationtime_ms": 0.1,
        "current_units": {"temperature_2m": "°C", "wind_speed_10m": "km/h"},
        "current": {
            "time": f"2026-11-20T{hour:02d}:15",
            "interval": 900,
            "temperature_2m": temperature,
            "apparent_temperature": 17.0,
            "relative_humidity_2m": 61,
            "weather_code": 2,
            "wind_speed_10m": 11.2,
            "is_day": 1,
        },
        "hourly": {
            "time": times,
            "temperature_2m": [10.0 + h % 24 for h in range(48)],
            "weather_code": [3] * 48,
            "precipitation_probability": [None if h == hour else 20 for h in range(48)],
            "precipitation": [0.0] * 48,
            "snowfall": [0.0] * 48,
            "wind_gusts_10m": [20.0] * 48,
            "is_day": [int(7 <= h % 24 < 18) for h in range(48)],
        },
        "daily": {
            "time": days,
            "weather_code": [2, 61],
            "temperature_2m_max": [21.0, 19.5],
            "temperature_2m_min": [11.0, 12.5],
            "precipitation_probability_max": [10, 80],
            "sunrise": ["2026-11-20T07:05", "2026-11-21T07:06"],
            "sunset": ["2026-11-20T17:10", "2026-11-21T17:09"],
        },
    }
    for series, values in (hours or {}).items():
        for h, v in values.items():
            reply["hourly"][series][h] = v
    return reply


class Service:
    """The Open-Meteo double: answers with `handler` and keeps every request."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.handler: Handler = lambda _: httpx.Response(200, json=open_meteo())

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return self.handler(request)


@pytest.fixture
def service() -> Service:
    return Service()


@contextlib.asynccontextmanager
async def serving(tmp_path: Path, service: Service, config: Config) -> AsyncGenerator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=config, paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(service))
    async with hub.running():
        yield hub


@pytest.fixture
async def hub(tmp_path: Path, service: Service) -> AsyncIterator[Hub]:
    async with serving(tmp_path, service, Config()) as hub:
        yield hub


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get("weather")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


def forecast(hub: Hub) -> Forecast:
    state = hub.state.get("weather.home")
    assert state is not None
    assert isinstance(state.value, Forecast)
    return state.value


def ahead(value: Forecast) -> tuple[float, float, float, float, bool, str]:
    """The alert fields."""
    return (
        value.rain_peak_mm,
        value.rain_prob,
        value.snow_cm,
        value.gust_max,
        value.thunder,
        value.alert,
    )


async def test_the_forecast_holds_now_the_next_24_hours_and_the_days(
    hub: Hub, service: Service
) -> None:
    await hub.connections.add("weather", SETTINGS)

    assert (await settled(hub)).status == "running"
    value = forecast(hub)
    assert value.location == "Athens"
    assert (value.temperature, value.code) == (18.4, 2)
    assert value.units.temperature == "°C"
    assert (value.current.temperature, value.current.code, value.current.is_day) == (18.4, 2, True)
    assert len(value.hourly) == 24
    assert value.hourly[0].time == "2026-11-20T14:00"
    assert value.hourly[0].precip_prob is None
    assert value.hourly[-1].time == "2026-11-21T13:00"
    assert [(d.date, d.min, d.max, d.precip_prob) for d in value.daily] == [
        ("2026-11-20", 11.0, 21.0, 10),
        ("2026-11-21", 12.5, 19.5, 80),
    ]
    query = service.requests[0].url.params
    assert (query["latitude"], query["longitude"]) == ("37.98", "23.73")
    assert (query["timezone"], query["temperature_unit"]) == ("Europe/Athens", "celsius")
    assert {"precipitation", "snowfall", "wind_gusts_10m"} <= set(query["hourly"].split(","))


@pytest.mark.parametrize(
    ("alert_hours", "expected"),
    [
        (None, (0.6, 8, 0, 28.4, False, "Rain from 05:00, up to 0.6 mm/h (8%)")),
        (1, (0, 8, 0, 6.5, False, "")),
    ],
    ids=["six hours by default", "one hour"],
)
async def test_alert_hours_sets_the_window_of_a_recorded_reply(
    hub: Hub, service: Service, alert_hours: int | None, expected: tuple[object, ...]
) -> None:
    reply = json.loads(CORFU.read_text())
    service.handler = lambda _: httpx.Response(200, json=reply)
    hours = {} if alert_hours is None else {"alert_hours": alert_hours}

    await hub.connections.add("weather", {**SETTINGS, "name": "Corfu", **hours})

    assert (await settled(hub)).status == "running"
    value = forecast(hub)
    assert (value.temperature, value.code) == (16.2, 80)
    assert value.hourly[1] == WeatherHour(
        time="2026-11-21T05:00",
        temperature=15.2,
        code=80,
        precip_prob=8,
        precip_mm=0.6,
        snow_cm=0,
        gust=28.4,
        is_day=False,
    )
    assert ahead(value) == expected


@pytest.mark.parametrize(
    ("hour", "hours", "expected"),
    [
        (14, {}, (0, 20, 0, 20, False, "")),
        (
            22,  # the window is 22:00 to 03:00; rain at 04:00 is outside it
            {
                "precipitation": {25: 6.0, 28: 9.0},
                "precipitation_probability": {25: 70, 28: 90},
                "wind_gusts_10m": {27: 48, 28: 80},
                "weather_code": {28: 95},
            },
            (6, 70, 0, 48, False, "Rain from 01:00, up to 6 mm/h (70%)"),
        ),
        (
            14,
            {
                "precipitation": {15: 2.0, 16: None},
                "precipitation_probability": dict.fromkeys(range(48)),
            },
            (2, 0, 0, 20, False, "Rain from 15:00, up to 2 mm/h"),
        ),
        (
            14,
            {"precipitation": {17: 4.2}, "weather_code": {17: 96}, "wind_gusts_10m": {18: 62}},
            (
                4.2,
                20,
                0,
                62,
                True,
                "Rain from 17:00, up to 4.2 mm/h (20%). Thunderstorms from 17:00. "
                "Gusts up to 62 km/h",
            ),
        ),
        (
            14,
            {"precipitation": {15: 0.5, 16: 0.6}, "snowfall": {15: 0.7, 16: 0.8}},
            (0.6, 20, 1.5, 20, False, "Snow from 15:00, 1.5 cm"),
        ),
    ],
    ids=["dry and calm", "across midnight", "no probability", "thunder from 96", "snow"],
)
async def test_the_alert_fields_cover_the_next_six_hours(
    hub: Hub,
    service: Service,
    hour: int,
    hours: dict[str, Mapping[int, object]],
    expected: tuple[object, ...],
) -> None:
    service.handler = lambda _: httpx.Response(200, json=open_meteo(hour=hour, hours=hours))

    await hub.connections.add("weather", SETTINGS)

    assert (await settled(hub)).status == "running"
    assert ahead(forecast(hub)) == expected


async def test_the_alert_is_in_the_hubs_language(tmp_path: Path, service: Service) -> None:
    hours: dict[str, Mapping[int, object]] = {
        "precipitation": {15: 5.5, 18: 1.0},
        "precipitation_probability": {15: 70},
        "snowfall": {18: 1.2},
        "wind_gusts_10m": {19: 55},
    }
    service.handler = lambda _: httpx.Response(200, json=open_meteo(hours=hours))

    async with serving(tmp_path, service, Config(hub=HubSettings(locale="el"))) as hub:
        await hub.connections.add("weather", SETTINGS)
        await settled(hub)

        assert forecast(hub).alert == (
            "Βροχή από 15:00, έως 5,5 mm/h (70%). Χιόνι από 18:00, 1,2 cm. Ριπές ανέμου έως 55 km/h"
        )


async def test_everyone_at_home_sees_it_and_its_alert(hub: Hub, service: Service) -> None:
    wet = open_meteo(hours={"precipitation": {15: 2.0}})
    service.handler = lambda _: httpx.Response(200, json=wet)
    await hub.connections.add("weather", SETTINGS)
    await settled(hub)

    entity = hub.operations.validate("weather.refresh", {"forecast": "weather.home"}).entity
    assert entity is not None
    assert (entity.type_id, entity.name, entity.guests) == ("weather.forecast", "Athens", True)
    assert forecast(hub).alert == "Rain from 15:00, up to 2 mm/h (20%)"
    # The agent's snapshot shows the alert fields, not the hours or days.
    assert summary(forecast(hub)) == (
        '{"location":"Athens","temperature":18.4,"code":2,"rain_peak_mm":2,"rain_prob":20,'
        '"snow_cm":0,"gust_max":20,"thunder":false,"alert":"Rain from 15:00, up to 2 mm/h (20%)"}'
    )


async def test_start_fetches_once_and_the_first_poll_does_not_fetch_again(
    hub: Hub, service: Service
) -> None:
    await hub.connections.add("weather", SETTINGS)
    await settled(hub)
    await asyncio.sleep(0.1)

    assert len(service.requests) == 1


async def test_a_guest_refreshes_the_forecast(hub: Hub, service: Service) -> None:
    await hub.connections.add("weather", SETTINGS)
    await settled(hub)
    service.handler = lambda _: httpx.Response(200, json=open_meteo(temperature=9.5, hour=23))

    await hub.operations.run("weather.refresh", {"forecast": "weather.home"}, GUEST)

    assert forecast(hub).current.temperature == 9.5
    assert forecast(hub).hourly[0].time == "2026-11-20T23:00"


async def test_a_refused_request_fails_the_start_with_open_meteos_reason(
    hub: Hub, service: Service
) -> None:
    refusal = {"error": True, "reason": "Invalid timezone"}
    service.handler = lambda _: httpx.Response(400, json=refusal)

    await hub.connections.add("weather", {**SETTINGS, "timezone": "Mars/Olympus"})

    info = await settled(hub)
    assert info.status == "error"
    assert info.problem is not None
    assert "Invalid timezone" in info.problem


@pytest.mark.parametrize(
    "answer",
    [
        {"current": {}},
        {**open_meteo(), "daily": {**open_meteo()["daily"], "sunset": ["2026-11-20T17:10"]}},
    ],
    ids=["missing fields", "series of different lengths"],
)
async def test_an_unexpected_answer_fails_the_start(
    hub: Hub, service: Service, answer: dict[str, Any]
) -> None:
    service.handler = lambda _: httpx.Response(200, json=answer)

    await hub.connections.add("weather", SETTINGS)

    info = await settled(hub)
    assert info.status == "error"
    assert info.problem is not None
    assert "unexpected forecast" in info.problem


async def test_an_unreachable_service_fails_a_refresh_with_a_plain_message(
    hub: Hub, service: Service
) -> None:
    await hub.connections.add("weather", SETTINGS)
    await settled(hub)

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    service.handler = down
    with pytest.raises(OperationFailed, match="Open-Meteo cannot be reached: connection refused"):
        await hub.operations.run("weather.refresh", {"forecast": "weather.home"}, GUEST)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
