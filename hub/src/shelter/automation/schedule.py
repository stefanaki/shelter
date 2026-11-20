"""Local wall time and the sun at the home: when time and sun triggers fall, and whether
time and sun conditions hold."""

from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta, tzinfo

from shelter.automation.model import DAYS, SunTrigger, TimeCondition, TimeTrigger, Trigger
from shelter.automation.sun import Location, sun_times

LOOKAHEAD_DAYS = 8  # so a trigger on one weekday is always found


class Schedule:
    """`tz` None is the system's local time."""

    def __init__(self, tz: tzinfo | None, location: Location | None) -> None:
        self._tz = tz
        self._location = location
        self._sun: dict[date, tuple[datetime | None, datetime | None]] = {}

    def local(self, at: float) -> datetime:
        """The aware local time at epoch `at`."""
        moment = datetime.fromtimestamp(at, UTC)
        return moment.astimezone(self._tz) if self._tz else moment.astimezone()

    def at(self, day: date, hhmm: str) -> datetime | None:
        """That wall time on that day, or None when the clocks skip it (DST starts)."""
        hour, minute = (int(x) for x in hhmm.split(":"))
        naive = datetime(day.year, day.month, day.day, hour, minute)
        when = naive.replace(tzinfo=self._tz) if self._tz else naive.astimezone()
        if self.local(when.timestamp()).replace(tzinfo=None) != naive:
            return None
        return when

    def sun(self, day: date) -> tuple[datetime | None, datetime | None]:
        """Sunrise and sunset on the local `day`; None for one that does not happen, or
        without a location."""
        if self._location is None:
            return None, None
        if day not in self._sun:
            if len(self._sun) > 16:
                self._sun.clear()
            self._sun[day] = sun_times(day, self._location)
        return self._sun[day]

    def sun_up(self, now: float) -> bool | None:
        """Whether the sun is up at `now`; None when it is not known."""
        local = self.local(now)
        rise, set_ = self.sun(local.date())
        if rise is None or set_ is None:
            return None
        return rise <= local < set_

    def due(self, trigger: TimeTrigger | SunTrigger, minute: datetime) -> str | None:
        """Why `trigger` fires at this local minute, or None."""
        if DAYS[minute.weekday()] not in trigger.days:
            return None
        if isinstance(trigger, TimeTrigger):
            return f"time {trigger.at}" if f"{minute:%H:%M}" == trigger.at else None
        when = self._sun_event(minute.date(), trigger)
        if when is None or self.local(when.timestamp()).replace(tzinfo=None) != minute.replace(
            tzinfo=None, second=0, microsecond=0
        ):
            return None
        offset = f" {trigger.offset:+d} min" if trigger.offset else ""
        return f"{trigger.event}{offset} ({minute:%H:%M})"

    def next_run(self, triggers: Iterable[Trigger], now: float) -> float | None:
        """When the first time or sun trigger fires after `now`, as epoch s."""
        found = [t for t in (self._next(t, now) for t in triggers) if t is not None]
        return min(found) if found else None

    def time_holds(self, condition: TimeCondition, now: float) -> bool:
        local = self.local(now)
        if DAYS[local.weekday()] not in condition.days:
            return False
        hm = f"{local:%H:%M}"
        after, before = condition.after, condition.before
        if after and before:
            return after <= hm < before if after <= before else (hm >= after or hm < before)
        return (after is None or hm >= after) and (before is None or hm < before)

    def _next(self, trigger: Trigger, now: float) -> float | None:
        if not isinstance(trigger, TimeTrigger | SunTrigger):
            return None
        today = self.local(now).date()
        for d in range(LOOKAHEAD_DAYS):
            day = today + timedelta(days=d)
            if DAYS[day.weekday()] not in trigger.days:
                continue
            if isinstance(trigger, TimeTrigger):
                when = self.at(day, trigger.at)
            else:
                when = self._sun_event(day, trigger)
            if when is not None and when.timestamp() > now:
                return when.timestamp()
        return None

    def _sun_event(self, day: date, trigger: SunTrigger) -> datetime | None:
        rise, set_ = self.sun(day)
        base = rise if trigger.event == "sunrise" else set_
        if base is None:
            return None
        return (base + timedelta(minutes=trigger.offset)).replace(second=0, microsecond=0)
