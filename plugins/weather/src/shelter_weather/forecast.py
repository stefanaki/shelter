"""A forecast as Open-Meteo gives it: now, the next hours and the next days."""

from dataclasses import dataclass

from shelter_core import Value


class WeatherUnits(Value):
    temperature: str
    wind_speed: str


class WeatherNow(Value):
    time: str  # local ISO time, to the minute
    temperature: float
    apparent: float
    humidity: float
    code: int  # WMO weather code
    wind_speed: float
    is_day: bool


class WeatherHour(Value):
    time: str
    temperature: float
    code: int
    precip_prob: float | None
    precip_mm: float
    snow_cm: float
    gust: float  # in units.wind_speed
    is_day: bool


class WeatherDay(Value):
    date: str  # YYYY-MM-DD
    code: int
    max: float
    min: float
    precip_prob: float | None
    sunrise: str
    sunset: str


@dataclass(frozen=True, slots=True)
class Reading:
    units: WeatherUnits
    current: WeatherNow
    hourly: list[WeatherHour]
    daily: list[WeatherDay]
