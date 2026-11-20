"""The weather plugin's entity type, `weather.forecast`: now, the next hours, the next days."""

from shelter_core import EntityType, Value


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
    is_day: bool


class WeatherDay(Value):
    date: str  # YYYY-MM-DD
    code: int
    max: float
    min: float
    precip_prob: float | None
    sunrise: str
    sunset: str


class Forecast(EntityType):
    location: str
    units: WeatherUnits
    current: WeatherNow
    hourly: list[WeatherHour]
    daily: list[WeatherDay]

    def describe(self) -> str:
        unit = self.units.temperature
        now = self.current
        parts = [
            f"{self.location}: {now.temperature:g}{unit} (feels {now.apparent:g}{unit})",
            f"humidity {now.humidity:g}%",
            f"WMO weather code {now.code}",
        ]
        for label, day in zip(("today", "tomorrow"), self.daily, strict=False):
            rain = f", rain {day.precip_prob:g}%" if day.precip_prob is not None else ""
            parts.append(f"{label} {day.min:g} to {day.max:g}{unit}{rain}")
        return ", ".join(parts)
