"""Weather: the forecast for one place from Open-Meteo, as a `weather.forecast` entity."""

from typing import Literal

from pydantic import Field
from shelter_core import Connection, Plugin, Ref, Settings, action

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
    alert_hours: int = Field(6, ge=1, le=24, description="Hours ahead that the alert fields cover")


class Weather(Connection[WeatherSettings]):
    async def start(self) -> None:
        # Everyone at home may see the weather, guests and the TV included.
        self.entities.add(LOCAL_ID, Forecast, self.settings.name, guests=True)
        await self.poll()  # a failed first fetch fails the start, and the hub retries
        self.every(self.settings.poll_minutes * 60, self.poll, now=False)

    async def poll(self) -> None:
        forecast = await open_meteo.fetch(
            self.http,
            location=self.settings.name,
            latitude=self.settings.latitude,
            longitude=self.settings.longitude,
            timezone=self.settings.timezone,
            temperature_unit=self.settings.temperature_unit,
            alert_hours=self.settings.alert_hours,
            locale=self.locale,
        )
        self.entities[LOCAL_ID].set(forecast)

    @action("Fetch the latest weather now.", guests=True, agent=False, timeout=30)
    async def refresh(self, forecast: Ref[Forecast]) -> None:
        await self.poll()


PLUGIN = Plugin(
    "weather",
    "Weather (Open-Meteo)",
    Weather,
    types=[Forecast],
    guidance=(
        "A weather.forecast's snapshot line shows the temperature and WMO code now and, for "
        "the next few hours, rain_peak_mm (mm/h), rain_prob (%), snow_cm, gust_max, thunder "
        "and `alert`, one line on rain, snow, thunder or strong gusts (empty when dry and "
        "calm; a long one only in the full value). Call state for the full value: also the "
        "next 24 hours (`hourly`) and 6 days (`daily`)."
    ),
)
