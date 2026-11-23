"""The Open-Meteo forecast API: one request, read into a `Forecast`."""

import asyncio
from typing import Literal

import httpx
from pydantic import BaseModel, ValidationError
from shelter_core import Locale, OperationFailed, OperationTimeout, describe_error

from shelter_weather.forecast import Forecast, WeatherDay, WeatherHour, WeatherNow, WeatherUnits
from shelter_weather.window import window

URL = "https://api.open-meteo.com/v1/forecast"
HOURS = 24
DAYS = 6
TIMEOUT = 15.0

_CURRENT = (
    "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day"
)
_HOURLY = (
    "temperature_2m,weather_code,precipitation_probability,precipitation,snowfall,"
    "wind_gusts_10m,is_day"
)
_DAILY = (
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,"
    "sunrise,sunset"
)


class _Units(BaseModel):
    temperature_2m: str = "°C"
    wind_speed_10m: str = "km/h"


class _Current(BaseModel):
    time: str
    temperature_2m: float
    apparent_temperature: float
    relative_humidity_2m: float
    weather_code: int
    wind_speed_10m: float
    is_day: int


class _Hourly(BaseModel):
    time: list[str]
    temperature_2m: list[float]
    weather_code: list[int]
    precipitation_probability: list[float | None]
    # A model past its horizon sends null; such an hour counts as none.
    precipitation: list[float | None]  # mm
    snowfall: list[float | None]  # cm
    wind_gusts_10m: list[float | None]
    is_day: list[int]


class _Daily(BaseModel):
    time: list[str]
    weather_code: list[int]
    temperature_2m_max: list[float]
    temperature_2m_min: list[float]
    precipitation_probability_max: list[float | None]
    sunrise: list[str]
    sunset: list[str]


class _Response(BaseModel):
    current_units: _Units = _Units()
    current: _Current
    hourly: _Hourly
    daily: _Daily


class _Refusal(BaseModel):
    reason: str


async def fetch(
    http: httpx.AsyncClient,
    *,
    location: str,
    latitude: float,
    longitude: float,
    timezone: str,
    temperature_unit: Literal["celsius", "fahrenheit"],
    alert_hours: int,
    locale: Locale,
) -> Forecast:
    """The forecast for one place. Times are local to `timezone`; the alert fields cover
    the next `alert_hours` hours, and the alert line is in `locale`."""
    params: dict[str, str | int | float] = {
        "latitude": latitude,
        "longitude": longitude,
        "timezone": timezone,
        "temperature_unit": temperature_unit,
        "current": _CURRENT,
        "hourly": _HOURLY,
        "daily": _DAILY,
        "forecast_days": DAYS,
    }
    try:
        async with asyncio.timeout(TIMEOUT):
            response = await http.get(URL, params=params)
    except TimeoutError:
        raise OperationTimeout(f"Open-Meteo did not answer in {TIMEOUT:g} s") from None
    except httpx.HTTPError as err:
        raise OperationFailed(f"Open-Meteo cannot be reached: {describe_error(err)}") from err
    if response.status_code == 400:
        # Open-Meteo says what is wrong with the settings, e.g. an unknown timezone.
        raise OperationFailed(f"Open-Meteo refused the request: {_reason(response)}")
    if not response.is_success:
        raise OperationFailed(f"Open-Meteo answered {response.status_code}")
    try:
        read = _Response.model_validate_json(response.content)
        return _forecast(read, location, alert_hours, locale)
    except ValueError as err:  # a ValidationError, or series of different lengths
        raise OperationFailed(f"Open-Meteo sent an unexpected forecast: {err}") from err


def _reason(response: httpx.Response) -> str:
    try:
        return _Refusal.model_validate_json(response.content).reason
    except ValidationError:
        return response.text[:200]


def _forecast(read: _Response, location: str, alert_hours: int, locale: Locale) -> Forecast:
    now, h, d = read.current, read.hourly, read.daily
    # The hourly series starts at midnight; keep the next HOURS from the current hour.
    first = next((i for i, t in enumerate(h.time) if t[:13] >= now.time[:13]), 0)
    series = zip(
        h.time,
        h.temperature_2m,
        h.weather_code,
        h.precipitation_probability,
        h.precipitation,
        h.snowfall,
        h.wind_gusts_10m,
        h.is_day,
        strict=True,
    )
    hours = [
        WeatherHour(
            time=t,
            temperature=temp,
            code=code,
            precip_prob=prob,
            precip_mm=mm or 0,
            snow_cm=cm or 0,
            gust=gust or 0,
            is_day=bool(day),
        )
        for t, temp, code, prob, mm, cm, gust, day in list(series)[first : first + HOURS]
    ]
    wind_unit = read.current_units.wind_speed_10m
    ahead = window(hours[:alert_hours], wind_unit=wind_unit, locale=locale)
    days = zip(
        d.time,
        d.weather_code,
        d.temperature_2m_max,
        d.temperature_2m_min,
        d.precipitation_probability_max,
        d.sunrise,
        d.sunset,
        strict=True,
    )
    return Forecast(
        location=location,
        temperature=now.temperature_2m,
        code=now.weather_code,
        rain_peak_mm=ahead.rain_peak_mm,
        rain_prob=ahead.rain_prob,
        snow_cm=ahead.snow_cm,
        gust_max=ahead.gust_max,
        thunder=ahead.thunder,
        alert=ahead.alert,
        units=WeatherUnits(temperature=read.current_units.temperature_2m, wind_speed=wind_unit),
        current=WeatherNow(
            time=now.time,
            temperature=now.temperature_2m,
            apparent=now.apparent_temperature,
            humidity=now.relative_humidity_2m,
            code=now.weather_code,
            wind_speed=now.wind_speed_10m,
            is_day=bool(now.is_day),
        ),
        hourly=hours,
        daily=[
            WeatherDay(
                date=date, code=code, max=hi, min=lo, precip_prob=rain, sunrise=rise, sunset=set_
            )
            for date, code, hi, lo, rain, rise, set_ in days
        ],
    )
