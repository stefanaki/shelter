"""Weather: the forecast for one place from Open-Meteo, as a `weather.forecast` entity."""

from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Connection, Plugin, Ref, Settings, action
from shelter_core.forms import ADVANCED, Labels, Unit

from shelter_weather import open_meteo
from shelter_weather.forecast import Forecast

LOCAL_ID = "home"


class WeatherSettings(Settings):
    name: str = Field("Home", description="Shown as the location name")
    latitude: Annotated[float, Unit("°")] = Field(ge=-90, le=90, examples=[37.98])
    longitude: Annotated[float, Unit("°")] = Field(ge=-180, le=180, examples=[23.73])
    timezone: str = Field(
        "auto",
        title="Time zone",
        description="An IANA name, or auto for the place's own",
        examples=["Europe/Athens"],
    )
    temperature_unit: Annotated[
        Literal["celsius", "fahrenheit"], Labels({"celsius": "°C", "fahrenheit": "°F"})
    ] = "celsius"
    poll_minutes: Annotated[int, Unit("min"), ADVANCED] = Field(
        10, ge=1, le=120, title="Poll interval"
    )
    alert_hours: Annotated[int, Unit("h")] = Field(
        6, ge=1, le=24, title="Alerts ahead", description="How far ahead the alert fields look"
    )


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
