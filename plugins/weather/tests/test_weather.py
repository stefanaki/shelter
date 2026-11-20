"""The weather plugin in a real hub, against a double of Open-Meteo."""

import asyncio
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter_core import OperationFailed
from shelter_weather import PLUGIN
from shelter_weather.forecast import Forecast

WAIT = 5.0
SETTINGS = {"name": "Athens", "latitude": 37.98, "longitude": 23.73, "timezone": "Europe/Athens"}
GUEST = Caller("guest", "guest phone")

type Handler = Callable[[httpx.Request], httpx.Response]


def open_meteo(*, temperature: float = 18.4, hour: int = 14) -> dict[str, Any]:
    """A forecast as Open-Meteo sends it: hourly from midnight, for two days."""
    hours = [f"2026-11-{20 + h // 24}T{h % 24:02d}:00" for h in range(48)]
    days = ["2026-11-20", "2026-11-21"]
    return {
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
            "time": hours,
            "temperature_2m": [10.0 + h % 24 for h in range(48)],
            "weather_code": [3] * 48,
            "precipitation_probability": [None if h == hour else 20 for h in range(48)],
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


@pytest.fixture
async def hub(tmp_path: Path, service: Service) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(
        config=Config(), paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(service)
    )
    async with hub.running():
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


async def test_the_forecast_holds_now_the_next_24_hours_and_the_days(
    hub: Hub, service: Service
) -> None:
    await hub.connections.add("weather", SETTINGS)

    assert (await settled(hub)).status == "running"
    value = forecast(hub)
    assert value.location == "Athens"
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


async def test_everyone_at_home_sees_it_and_the_agent_gets_one_line(hub: Hub) -> None:
    await hub.connections.add("weather", SETTINGS)
    await settled(hub)

    entity = hub.operations.validate("weather.refresh", {"forecast": "weather.home"}).entity
    assert entity is not None
    assert (entity.type_id, entity.name, entity.guests) == ("weather.forecast", "Athens", True)
    assert forecast(hub).describe() == (
        "Athens: 18.4°C (feels 17°C), humidity 61%, WMO weather code 2, "
        "today 11 to 21°C, rain 10%, tomorrow 12.5 to 19.5°C, rain 80%"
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
