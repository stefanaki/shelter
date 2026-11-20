"""Whether an automation's conditions hold when a trigger fires."""

from collections.abc import Callable

from shelter_core import EntityState

from shelter.automation.model import Condition, StateCondition, TimeCondition
from shelter.automation.schedule import Schedule
from shelter.automation.triggers import same

type Lookup = Callable[[str], EntityState | None]


def holds(condition: Condition, state: Lookup, schedule: Schedule, now: float) -> bool:
    """A state condition on an offline entity, or a sun condition while the sun's times are
    not known, does not hold."""
    if isinstance(condition, StateCondition):
        return _state_holds(condition, state(condition.entity))
    if isinstance(condition, TimeCondition):
        return schedule.time_holds(condition, now)
    up = schedule.sun_up(now)
    return up is not None and up == (condition.sun == "up")


def _state_holds(condition: StateCondition, current: EntityState | None) -> bool:
    if current is None or current.status == "offline" or current.value is None:
        return False
    value = current.value.model_dump(mode="json").get(condition.field)
    if condition.op in ("is", "is_not"):
        return same(value, condition.value) == (condition.op == "is")
    a, b = _number(value), _number(condition.value)
    if a is None or b is None:
        return False
    return a > b if condition.op == "above" else a < b


def _number(value: object) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None
