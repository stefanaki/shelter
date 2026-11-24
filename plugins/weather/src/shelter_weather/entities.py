"""The forecast entity, `weather.forecast`: now, the next hours, the next days."""

from collections.abc import Awaitable, Callable

from shelter_core import Entity, State, action

from shelter_weather.forecast import WeatherDay, WeatherHour, WeatherNow, WeatherUnits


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


class Forecast(Entity[ForecastState]):
    def __init__(self, local_id: str, name: str, poll: Callable[[], Awaitable[None]]) -> None:
        # Everyone at home may see the weather, guests and the TV included.
        super().__init__(local_id, name=name, guests=True)
        self._poll = poll

    @action("Fetch the latest weather now.", guests=True, agent=False, timeout=30)
    async def refresh(self) -> None:
        await self._poll()
