from shelter_core import Connection, Locale

from shelter_weather import open_meteo
from shelter_weather.entities import Forecast, ForecastState
from shelter_weather.forecast import Reading
from shelter_weather.settings import WeatherSettings
from shelter_weather.window import window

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
