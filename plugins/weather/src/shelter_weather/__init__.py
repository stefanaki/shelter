"""Weather: the forecast for one place from Open-Meteo, as a `weather.forecast` entity."""

from typing import Literal

from pydantic import Field
from shelter_core import Connection, Plugin, Ref, Scope, Settings, action

from shelter_weather import open_meteo
from shelter_weather.forecast import Forecast

LOCAL_ID = "home"


class WeatherSettings(Settings):
    name: str = Field("Home", description="Shown as the location name")
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    timezone: str = Field("auto", description="IANA name, e.g. Europe/Athens, or auto")
    temperature_unit: Literal["celsius", "fahrenheit"] = "celsius"
    poll_minutes: int = Field(10, ge=1, le=120)


class Weather(Connection[WeatherSettings]):
    def __init__(self, scope: Scope, settings: WeatherSettings) -> None:
        super().__init__(scope, settings)
        self._fresh = False

    async def start(self) -> None:
        # Everyone at home may see the weather, guests and the TV included.
        self.entities.add(LOCAL_ID, Forecast, self.settings.name, guests=True)
        await self._fetch()  # a failed first fetch fails the start, and the hub retries
        self._fresh = True
        self.every(self.settings.poll_minutes * 60, self.poll)

    async def poll(self) -> None:
        if self._fresh:  # `every` runs at once, just after the fetch in `start`
            self._fresh = False
            return
        await self._fetch()

    async def _fetch(self) -> None:
        forecast = await open_meteo.fetch(
            self.http,
            location=self.settings.name,
            latitude=self.settings.latitude,
            longitude=self.settings.longitude,
            timezone=self.settings.timezone,
            temperature_unit=self.settings.temperature_unit,
        )
        self.entities[LOCAL_ID].set(forecast)

    @action("Fetch the latest weather now.", guests=True, agent=False, timeout=30)
    async def refresh(self, forecast: Ref[Forecast]) -> None:
        await self._fetch()


PLUGIN = Plugin(
    "weather",
    "Weather (Open-Meteo)",
    Weather,
    types=[Forecast],
    guidance="weather.forecast entities hold the current conditions, the next 24 h and 6 days.",
)
