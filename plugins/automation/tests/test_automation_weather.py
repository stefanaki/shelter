"""The weather alert as an automation (§7.3): the forecast's alert fields drive a trigger and
a condition, and its alert line is the message of the step. The weather plugin is the
installed one and Open-Meteo a double; a test plugin takes the message where v2 pushed it."""

import copy
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from automation_home import Home, serve, until
from shelter.discovery import installed
from shelter_core import Connection, ConnectionHost, Plugin, Settings, action

# Weather's own recording, read from its tests rather than imported: a plugin's tests import
# no other plugin. Corfu on 2026-11-21 at 04:15: showers at 05:00 and 06:00, under 1 mm.
CORFU = Path(__file__).parents[2] / "weather" / "tests" / "open_meteo_corfu.json"
DRY: dict[str, Any] = json.loads(CORFU.read_text())
SETTINGS = {"name": "Corfu", "latitude": 39.62, "longitude": 19.92, "timezone": "auto"}
REFRESH = ("weather.home", "weather.forecast.refresh")


class Outbox(Connection[Settings]):
    def __init__(self, host: ConnectionHost[Settings]) -> None:
        super().__init__(host)
        self.sent: list[str] = []

    async def start(self) -> None:
        pass

    @action("Send a message.")
    async def push(self, message: str) -> None:
        self.sent.append(message)


OUTBOX = Plugin("outbox", "Outbox", Outbox)


def turned_wet(probability: int) -> dict[str, Any]:
    reply = copy.deepcopy(DRY)
    reply["hourly"]["precipitation"][5] = 6.0
    reply["hourly"]["precipitation_probability"][5] = probability
    return reply


class OpenMeteo:
    def __init__(self) -> None:
        self.forecast = DRY

    def __call__(self, request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=self.forecast)


@pytest.fixture
def open_meteo() -> OpenMeteo:
    return OpenMeteo()


@pytest.fixture
async def home(tmp_path: Path, open_meteo: OpenMeteo) -> AsyncIterator[Home]:
    (weather,) = (plugin for plugin in installed() if plugin.id == "weather")
    transport = httpx.MockTransport(open_meteo)
    async with serve(tmp_path, plugins=[weather, OUTBOX], transport=transport) as running:
        for connection, settings in (("weather", SETTINGS), ("outbox", {})):
            await running.kernel.supervisor.add(connection, settings)
            await running.kernel.until_status(connection, "running")
        yield running


async def test_rain_ahead_sends_the_alert_line(home: Home, open_meteo: OpenMeteo) -> None:
    outbox = home.kernel.running("outbox", Outbox)
    await home.save(
        name="Rain ahead",
        triggers=[{"kind": "state", "entity": "weather.home", "field": "rain_peak_mm", "above": 4}],
        conditions=[
            {
                "kind": "state",
                "entity": "weather.home",
                "field": "rain_prob",
                "op": "above",
                "value": 50,
            }
        ],
        steps=[{"target": "outbox", "op": "outbox.push", "args": {"message": "{new.alert}"}}],
    )

    async def report(forecast: dict[str, Any]) -> None:
        open_meteo.forecast = forecast
        await home.call(*REFRESH)

    await report(turned_wet(30))  # rises above the line, but rain is unlikely
    await report(DRY)
    assert await home.causes("automation.rain_ahead", 0) == []
    assert outbox.sent == []

    await report(turned_wet(70))

    await until(lambda: bool(outbox.sent))
    assert outbox.sent == ["Rain from 05:00, up to 6 mm/h (70%)"]
