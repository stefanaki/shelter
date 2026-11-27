"""Each plug's energy history, which the hub keeps: its power each minute for 30 days, and
the energy it used each day. A plug itself knows only today and this month."""

from collections.abc import Sequence
from datetime import date, datetime, time, tzinfo
from typing import Literal

from pydantic import BaseModel
from shelter_core import Series, SeriesData, Store

DAY = 86400
POWER_KEPT = 30 * DAY

type PowerRange = Literal["1h", "6h", "24h", "7d", "30d"]
type EnergyRange = Literal["30d", "12m"]

# Each range's span, and the width of one point of the chart, in seconds.
POWER_RANGES: dict[PowerRange, tuple[int, int]] = {
    "1h": (3600, 60),
    "6h": (6 * 3600, 300),
    "24h": (DAY, 900),
    "7d": (7 * DAY, 3600),
    "30d": (30 * DAY, 6 * 3600),
}


class PowerSample(BaseModel):
    at: float
    watts: float


class DayEnergy(BaseModel):
    day: date
    kwh: float


class EnergyHistory:
    """Records by plug: a record's group is the plug's local id. Days are the hub's, in `tz`
    (None: the system's zone)."""

    def __init__(self, store: Store, tz: tzinfo | None) -> None:
        self._power = store.collection("power", PowerSample)
        self._energy = store.collection("energy", DayEnergy)
        self._tz = tz

    async def record(
        self, plug: str, at: float, power: float | None, energy_today: float | None
    ) -> None:
        if power is not None:
            sample = PowerSample(at=at, watts=power)
            await self._power.put(f"{plug}@{at:.0f}", sample, group=plug, at=at)
        if energy_today is not None:
            day = self._day(at)
            await self._energy.put(
                f"{plug}:{day.isoformat()}",
                DayEnergy(day=day, kwh=energy_today),
                group=plug,
                at=self._midnight(day),
            )

    async def prune(self, now: float) -> None:
        await self._power.delete(before=now - POWER_KEPT)

    async def power(self, plug: str, name: str, period: PowerRange, now: float) -> SeriesData:
        """The plug's mean power in each point of the period; None where nothing was
        recorded."""
        span, width = POWER_RANGES[period]
        first = (now - span) // width * width
        samples = await self._power.list(group=plug, since=first)
        times = [first + i * width for i in range(int((now - first) // width) + 1)]
        sums = [0.0] * len(times)
        counts = [0] * len(times)
        for sample in samples:
            point = int((sample.at - first) // width)
            if 0 <= point < len(times):
                sums[point] += sample.watts
                counts[point] += 1
        values = [s / c if c else None for s, c in zip(sums, counts, strict=True)]
        return SeriesData(unit="W", times=times, series=[Series(name=name, values=values)])

    async def energy(self, plug: str, name: str, period: EnergyRange, now: float) -> SeriesData:
        """The energy the plug used each day of the last 30, or each month of the last 12."""
        today = self._day(now)
        if period == "30d":
            starts = [date.fromordinal(today.toordinal() - back) for back in range(29, -1, -1)]
            days = await self._days(plug, starts[0])
            by_start = {d.day: d.kwh for d in days}
            values = [by_start.get(start) for start in starts]
        else:
            starts = [_months_before(today, back) for back in range(11, -1, -1)]
            days = await self._days(plug, starts[0])
            values = [_sum_of_month(days, start) for start in starts]
        times = [self._midnight(start) for start in starts]
        return SeriesData(unit="kWh", times=times, series=[Series(name=name, values=values)])

    async def _days(self, plug: str, first: date) -> Sequence[DayEnergy]:
        return await self._energy.list(group=plug, since=self._midnight(first))

    def _day(self, at: float) -> date:
        return datetime.fromtimestamp(at, self._tz).date()

    def _midnight(self, day: date) -> float:
        # Naive when tz is None, which `timestamp` reads as the system's zone.
        return datetime.combine(day, time(), tzinfo=self._tz).timestamp()


def _months_before(day: date, months: int) -> date:
    """The first day of the month `months` before the month of `day`."""
    index = day.year * 12 + day.month - 1 - months
    return date(index // 12, index % 12 + 1, 1)


def _sum_of_month(days: Sequence[DayEnergy], start: date) -> float | None:
    month = [d.kwh for d in days if (d.day.year, d.day.month) == (start.year, start.month)]
    return sum(month) if month else None
