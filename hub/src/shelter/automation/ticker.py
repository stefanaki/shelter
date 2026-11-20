"""The minute ticker: which time and sun triggers fire as local wall time moves on."""

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from shelter.automation.model import SavedAutomation, SunTrigger, TimeTrigger
from shelter.automation.schedule import Schedule

log = logging.getLogger(__name__)

MINUTE = 60.0
# A late tick still fires the minutes it missed, up to this many; a longer gap (the hub was
# down, the machine slept) fires only the minute it ends in.
CATCH_UP = 3


@dataclass(frozen=True, slots=True)
class Firing:
    automation: str  # its local id
    cause: str


def minute_of(at: float) -> float:
    return at - at % MINUTE


class Ticker:
    def __init__(self, schedule: Schedule) -> None:
        self._schedule = schedule
        # (automation, local day, HH:MM) already fired: a wall time the clocks repeat when
        # DST ends fires once.
        self._fired: set[tuple[str, date, str]] = set()

    def tick(
        self, previous: float, minute: float, automations: Iterable[SavedAutomation]
    ) -> list[Firing]:
        """What fires in the minutes after `previous` up to `minute` (epoch s, whole
        minutes)."""
        gap = round((minute - previous) / MINUTE)
        if gap <= 0:
            return []
        first = 1 if gap <= CATCH_UP else gap
        timed = [a for a in automations if a.enabled and a.triggers]
        fired: list[Firing] = []
        for k in range(first, gap + 1):
            local = self._schedule.local(previous + k * MINUTE)
            key = (local.date(), f"{local:%H:%M}")
            for automation in timed:
                if (automation.id, *key) in self._fired:
                    continue
                cause = self._due(automation, local)
                if cause is not None:
                    self._fired.add((automation.id, *key))
                    fired.append(Firing(automation.id, cause))
        yesterday = self._schedule.local(minute).date() - timedelta(days=1)
        self._fired = {f for f in self._fired if f[1] >= yesterday}
        return fired

    def _due(self, automation: SavedAutomation, local: datetime) -> str | None:
        for trigger in automation.triggers:
            if not isinstance(trigger, TimeTrigger | SunTrigger):
                continue
            try:
                cause = self._schedule.due(trigger, local)
            except Exception:
                log.exception("automation %s: checking a trigger failed", automation.id)
                continue
            if cause is not None:
                return cause
        return None
