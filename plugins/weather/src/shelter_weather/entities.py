"""The forecast entity, `weather.forecast`: now, the next hours, the next days."""

from collections.abc import Awaitable, Callable

from shelter_core import Entity, Locale, State, action

from shelter_weather.forecast import Reading, WeatherDay, WeatherHour, WeatherNow, WeatherUnits
from shelter_weather.window import window


class ForecastState(State):
    location: str
    temperature: float  # now
    code: int  # now
    # Over the next `alert_hours` hours (a setting), from the current one:
    rain_peak_mm: float  # the highest hourly precipitation
    rain_prob: float  # the highest probability; 0 when the model gives none
    snow_cm: float  # the sum
    gust_max: float
    thunder: bool
    alert: str  # one line in the hub's language; empty while dry and calm
    units: WeatherUnits
    current: WeatherNow
    hourly: list[WeatherHour]
    daily: list[WeatherDay]


def forecast_state(
    reading: Reading, *, location: str, alert_hours: int, locale: Locale
) -> ForecastState:
    ahead = window(reading.hourly[:alert_hours], wind_unit=reading.units.wind_speed, locale=locale)
    return ForecastState(
        location=location,
        temperature=reading.current.temperature,
        code=reading.current.code,
        rain_peak_mm=ahead.rain_peak_mm,
        rain_prob=ahead.rain_prob,
        snow_cm=ahead.snow_cm,
        gust_max=ahead.gust_max,
        thunder=ahead.thunder,
        alert=ahead.alert,
        units=reading.units,
        current=reading.current,
        hourly=reading.hourly,
        daily=reading.daily,
    )


class Forecast(Entity[ForecastState]):
    def __init__(self, local_id: str, name: str, poll: Callable[[], Awaitable[None]]) -> None:
        # Everyone at home may see the weather, guests and the TV included.
        super().__init__(local_id, name=name, guests=True)
        self._poll = poll

    @action("Fetch the latest weather now.", guests=True, agent=False, timeout=30)
    async def refresh(self) -> None:
        await self._poll()
