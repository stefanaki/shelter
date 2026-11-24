from shelter_core import Connection

from shelter_weather import open_meteo
from shelter_weather.entities import Forecast, forecast_state
from shelter_weather.settings import WeatherSettings

LOCAL_ID = "home"


class Weather(Connection[WeatherSettings]):
    async def start(self) -> None:
        self._forecast = self.add(Forecast(LOCAL_ID, self.settings.name, self.poll))
        await self.poll()  # a failed first fetch fails the start, and the hub retries
        self.every(self.settings.poll_minutes * 60, self.poll, now=False)

    async def poll(self) -> None:
        reading = await open_meteo.fetch(
            self.http,
            latitude=self.settings.latitude,
            longitude=self.settings.longitude,
            timezone=self.settings.timezone,
            temperature_unit=self.settings.temperature_unit,
        )
        self._forecast.state = forecast_state(
            reading,
            location=self.settings.name,
            alert_hours=self.settings.alert_hours,
            locale=self.locale,
        )
