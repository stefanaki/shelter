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
