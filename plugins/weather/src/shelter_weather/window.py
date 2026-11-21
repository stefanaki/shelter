"""The alert fields: what the next hours hold, and one line that says it."""

from collections.abc import Sequence
from dataclasses import dataclass

from shelter_core import Locale

from shelter_weather.forecast import WeatherHour

# The WMO codes 95 to 99 Open-Meteo sends: thunderstorm, with slight hail, with heavy hail.
THUNDER = frozenset({95, 96, 99})
# Gusts at or over this (km/h, Beaufort 7) make the line; below it the window is calm.
GUSTY = 50.0

_TEXT: dict[Locale, dict[str, str]] = {
    "en": {
        "rain": "Rain from {at}, up to {mm} mm/h",
        "snow": "Snow from {at}, {cm} cm",
        "thunder": "Thunderstorms from {at}",
        "gusts": "Gusts up to {speed} {unit}",
    },
    "el": {
        "rain": "Βροχή από {at}, έως {mm} mm/h",
        "snow": "Χιόνι από {at}, {cm} cm",
        "thunder": "Καταιγίδες από {at}",
        "gusts": "Ριπές ανέμου έως {speed} {unit}",
    },
}


@dataclass(frozen=True, slots=True)
class Window:
    rain_peak_mm: float
    rain_prob: float
    snow_cm: float
    gust_max: float
    thunder: bool
    alert: str


def window(hours: Sequence[WeatherHour], *, wind_unit: str, locale: Locale) -> Window:
    """The fields over `hours`, with the alert line in `locale`."""
    rain_prob = max((h.precip_prob for h in hours if h.precip_prob is not None), default=0)
    snow_cm = round(sum(h.snow_cm for h in hours), 2)
    gust_max = max((h.gust for h in hours), default=0)
    return Window(
        rain_peak_mm=max((h.precip_mm for h in hours), default=0),
        rain_prob=rain_prob,
        snow_cm=snow_cm,
        gust_max=gust_max,
        thunder=any(h.code in THUNDER for h in hours),
        alert=_alert(hours, rain_prob, snow_cm, gust_max, wind_unit, locale),
    )


def _alert(
    hours: Sequence[WeatherHour],
    rain_prob: float,
    snow_cm: float,
    gust_max: float,
    wind_unit: str,
    locale: Locale,
) -> str:
    text = _TEXT[locale]
    parts: list[str] = []
    # An hour with snow counts as snow, though its precipitation includes it.
    rain = [h for h in hours if h.precip_mm > 0 and h.snow_cm == 0]
    if rain:
        peak = max(h.precip_mm for h in rain)
        line = text["rain"].format(at=_clock(rain[0]), mm=_number(peak, locale))
        parts.append(f"{line} ({rain_prob:g}%)" if rain_prob else line)
    if snow_cm > 0:
        first = next(h for h in hours if h.snow_cm > 0)
        parts.append(text["snow"].format(at=_clock(first), cm=_number(snow_cm, locale)))
    storm = next((h for h in hours if h.code in THUNDER), None)
    if storm:
        parts.append(text["thunder"].format(at=_clock(storm)))
    if gust_max >= GUSTY:
        parts.append(text["gusts"].format(speed=_number(gust_max, locale), unit=wind_unit))
    return ". ".join(parts)


def _clock(hour: WeatherHour) -> str:
    return hour.time[11:16]


def _number(value: float, locale: Locale) -> str:
    return f"{value:g}".replace(".", ",") if locale == "el" else f"{value:g}"
