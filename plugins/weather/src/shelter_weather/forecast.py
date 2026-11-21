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


class Forecast(EntityType):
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
        if self.alert:
            parts.append(f"next hours: {self.alert}")
        return ", ".join(parts)
