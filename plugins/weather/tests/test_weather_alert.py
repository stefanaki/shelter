"""The weather alert as an automation (§6.1): the forecast's alert fields drive a trigger and
a condition, and its alert line is the push. Open-Meteo and the push service are doubles."""

import asyncio
import copy
import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from live import NOTES, WAIT, Running, serve
from shelter.automation import PLUGIN as AUTOMATION
from shelter.caller import Caller
from shelter.config import Config
from shelter.notify import PLUGIN as NOTIFY
from shelter_weather import PLUGIN as WEATHER
from test_notify import PushService

OWNER = Caller("owner", "test")
# Recorded for Corfu on 2026-11-21 at 04:15: showers at 05:00 and 06:00, under 1 mm.
DRY: dict[str, Any] = json.loads(Path(__file__).with_name("open_meteo_corfu.json").read_text())
SETTINGS = {"name": "Corfu", "latitude": 39.62, "longitude": 19.92, "timezone": "auto"}


def turned_wet(probability: int) -> dict[str, Any]:
    reply = copy.deepcopy(DRY)
    reply["hourly"]["precipitation"][5] = 6.0
    reply["hourly"]["precipitation_probability"][5] = probability
    return reply


class Services:
    """Open-Meteo, answering with `forecast`, and the push service."""

    def __init__(self) -> None:
        self.forecast = DRY
        self.push = PushService()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.open-meteo.com":
            return httpx.Response(200, json=self.forecast)
        return self.push.handle(request)


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def run(running: Running, op: str, **args: Any) -> Any:
    return await running.hub.operations.run(op, args, OWNER, confirmed=True)


@pytest.fixture
def services() -> Services:
    return Services()


@pytest.fixture
async def home(tmp_path: Path, services: Services) -> AsyncIterator[Running]:
    config = Config(plugins={"notify": {"subject": "mailto:home@example.org"}})
    plugins = [NOTES, WEATHER, AUTOMATION, NOTIFY]
    async with serve(tmp_path, plugins, config, transport=httpx.MockTransport(services)) as running:
        await running.hub.connections.add("weather", SETTINGS)
        for connection in ("weather", "automation", "notify"):
            await until_status(running, connection, "running")
        yield running


async def test_rain_ahead_pushes_the_alert_line(home: Running, services: Services) -> None:
    async with httpx.AsyncClient(base_url=home.base, timeout=WAIT) as phone:
        phone.headers["Authorization"] = f"Bearer {await home.token()}"
        browser = services.push.browser("phone")
        await phone.post("/api/notify/subscribe", json=browser.subscription())
    await run(
        home,
        "automation.save",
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
        steps=[{"op": "notify.push", "args": {"message": "{new.alert}"}}],
    )

    async def report(forecast: dict[str, Any]) -> None:
        services.forecast = forecast
        await run(home, "weather.refresh", forecast="weather.home")

    await report(turned_wet(30))  # rises above the line, but rain is unlikely
    await report(DRY)
    await asyncio.sleep(0.1)
    assert services.push.to("phone") == []

    await report(turned_wet(70))

    async with asyncio.timeout(WAIT):
        while not services.push.to("phone"):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    [pushed] = services.push.to("phone")
    assert pushed["body"] == "Rain from 05:00, up to 6 mm/h (70%)"
