"""A plug's history as the plug itself keeps it, read when a chart asks: its mean power every
5 minutes or every hour, and the energy it used each day and each month. Nothing is stored
in the hub."""

from datetime import date, datetime, time, timedelta, tzinfo
from typing import Literal

from shelter_core import Series, SeriesData

from shelter_tapo.kasa_plug import POWER_POINTS, KasaPlug, PowerStep

HOUR = 3600
DAY = 24 * HOUR

type PowerRange = Literal["1h", "6h", "24h", "7d", "30d"]
type EnergyRange = Literal["30d", "12m"]

# Each range's span in seconds, and the minutes of one point.
POWER_RANGES: dict[PowerRange, tuple[int, PowerStep]] = {
    "1h": (HOUR, 5),
    "6h": (6 * HOUR, 5),
    "24h": (DAY, 5),
    "7d": (7 * DAY, 60),
    "30d": (30 * DAY, 60),
}
DAYS_SHOWN = 30
MONTHS_SHOWN = 12


async def power_series(plug: KasaPlug, period: PowerRange) -> SeriesData:
    """The plug's mean power at each point of the period; None where it has none. The plug
    answers at most POWER_POINTS points at a time."""
    span, minutes = POWER_RANGES[period]
    step = minutes * 60
    # Up to the current point, on the points' bounds: the plug refuses a request shorter
    # than one point.
    last = (int(plug.clock.timestamp()) // step + 1) * step
    times: list[float] = []
    values: list[float | None] = []
    for start in range(last - span, last, POWER_POINTS * step):
        end = min(start + POWER_POINTS * step, last)
        watts = await plug.power_data(start, end, minutes)
        times.extend(float(start + i * step) for i in range(len(watts)))
        values.extend(None if w < 0 else float(w) for w in watts)
    return SeriesData(unit="W", times=times, series=[Series(name=plug.name, values=values)])


async def energy_series(plug: KasaPlug, period: EnergyRange) -> SeriesData:
    """The kWh the plug used each of the last 30 days, or each of the last 12 months."""
    clock = plug.clock
    today = clock.date()
    zone = clock.tzinfo
    if period == "30d":
        days = [today - timedelta(days=back) for back in range(DAYS_SHOWN - 1, -1, -1)]
        wh = await _per_day(plug, days)
        starts = days
    else:
        starts = [_months_before(today, back) for back in range(MONTHS_SHOWN - 1, -1, -1)]
        wh = await _per_month(plug, starts)
    return SeriesData(
        unit="kWh",
        times=[_midnight(start, zone) for start in starts],
        series=[Series(name=plug.name, values=[w / 1000 for w in wh])],
    )


async def _per_day(plug: KasaPlug, days: list[date]) -> list[int]:
    """The plug answers a whole quarter of days at a time."""
    quarters: dict[date, list[int]] = {}
    for quarter in dict.fromkeys(_quarter_of(day) for day in days):
        quarters[quarter] = await plug.energy_data(quarter, 1440)
    return [_at(quarters[_quarter_of(day)], (day - _quarter_of(day)).days) for day in days]


async def _per_month(plug: KasaPlug, months: list[date]) -> list[int]:
    """The plug answers a whole year of months at a time."""
    years: dict[int, list[int]] = {}
    for year in dict.fromkeys(month.year for month in months):
        years[year] = await plug.energy_data(date(year, 1, 1), 43200)
    return [_at(years[month.year], month.month - 1) for month in months]


def _at(values: list[int], index: int) -> int:
    """0 past the end of the plug's answer: a day it has not reached yet."""
    return values[index] if index < len(values) else 0


def _quarter_of(day: date) -> date:
    return date(day.year, (day.month - 1) // 3 * 3 + 1, 1)


def _months_before(day: date, months: int) -> date:
    """The first day of the month `months` before the month of `day`."""
    index = day.year * 12 + day.month - 1 - months
    return date(index // 12, index % 12 + 1, 1)


def _midnight(day: date, zone: tzinfo | None) -> float:
    return datetime.combine(day, time(), tzinfo=zone).timestamp()
