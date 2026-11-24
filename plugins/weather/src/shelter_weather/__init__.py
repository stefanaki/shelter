from shelter_core import Plugin

from shelter_weather.connection import Weather
from shelter_weather.entities import Forecast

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
