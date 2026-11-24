"""An automation in one line of English: when it runs and what it does. The entity's state
keeps it, for cards and the agent's `state` tool."""

from collections.abc import Iterable, Mapping, Sequence

from pydantic import JsonValue
from shelter_core import Call

from shelter_automation.model import (
    DAYS,
    Condition,
    Delay,
    EventTrigger,
    SavedAutomation,
    StateCondition,
    StateTrigger,
    SunTrigger,
    TimeCondition,
    TimeTrigger,
    Trigger,
)

LIMIT = 400


def summary(automation: SavedAutomation) -> str:
    steps = _steps(automation.steps)
    if automation.scene:
        return _cut(steps)
    when = " or ".join(_trigger(t) for t in automation.triggers)
    conditions = " and ".join(_condition(c) for c in automation.conditions)
    only = f", only if {conditions}" if conditions else ""
    return _cut(f"{when}{only}: {steps}")


def _steps(steps: Iterable[Call | Delay]) -> str:
    return "; ".join(
        f"wait {s.delay:g} s"
        if isinstance(s, Delay)
        else f"{s.op} {s.target} {_args(s.args)}".strip()
        for s in steps
    )


def _trigger(t: Trigger) -> str:
    if isinstance(t, TimeTrigger):
        return f"{_days(t.days)} at {t.at}"
    if isinstance(t, SunTrigger):
        offset = f" {t.offset:+d} min" if t.offset else ""
        return f"{_days(t.days)} at {t.event}{offset}"
    if isinstance(t, EventTrigger):
        return _event_trigger(t)
    return _state_trigger(t)


def _state_trigger(t: StateTrigger) -> str:
    what = f"{t.entity} {t.field}" if t.field else t.entity
    if t.above is not None:
        return f"when {what} rises above {t.above:g}"
    if t.below is not None:
        return f"when {what} falls below {t.below:g}"
    was = f" from {_show(t.was)}" if t.was is not None else ""
    to = f" to {_show(t.to)}" if t.to is not None else ""
    return f"when {what} changes{was}{to}"


def _event_trigger(t: EventTrigger) -> str:
    matching = f" with {_args(t.match)}" if t.match else ""
    return f"when {t.entity} emits {t.event}{matching}"


def _condition(c: Condition) -> str:
    if isinstance(c, StateCondition):
        return f"{c.entity} {c.field} {c.op.replace('_', ' ')} {_show(c.value)}"
    if isinstance(c, TimeCondition):
        parts = [
            f"after {c.after}" if c.after else "",
            f"before {c.before}" if c.before else "",
            "" if len(c.days) == len(DAYS) else _days(c.days),
        ]
        return " ".join(p for p in parts if p)
    return f"the sun is {c.sun}"


def _days(days: Sequence[str]) -> str:
    if len(set(days)) == len(DAYS):
        return "every day"
    if list(days) == list(DAYS[:5]):
        return "weekdays"
    if list(days) == list(DAYS[5:]):
        return "weekends"
    return ", ".join(days)


def _args(args: Mapping[str, JsonValue]) -> str:
    return " ".join(f"{k}={_show(v)}" for k, v in args.items() if v is not None)


def _show(value: JsonValue) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return "none" if value is None else str(value)


def _cut(text: str) -> str:
    return text if len(text) <= LIMIT else text[: LIMIT - 1] + "…"
