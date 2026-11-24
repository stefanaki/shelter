"""State and event triggers, indexed by entity: which automations a change of an entity's value,
or an event it emits, fires."""

from collections.abc import Iterable
from dataclasses import dataclass

from shelter_core import EventEmitted, StateChanged

from shelter_automation.model import EventTrigger, SavedAutomation, StateTrigger
from shelter_automation.references import Seen, resolve

CAUSE_LIMIT = 300
VALUE_LIMIT = 80


@dataclass(frozen=True, slots=True)
class Firing:
    automation: str  # its local id
    cause: str
    seen: Seen | None = None


def same(a: object, b: object) -> bool:
    """Equal, without True == 1."""
    return a == b and isinstance(a, bool) == isinstance(b, bool)


def number(value: object) -> float | None:
    """The value as a number, or None for anything else (true is not 1)."""
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def show(value: object) -> str:
    if isinstance(value, bool):
        text = "true" if value else "false"
    else:
        text = "none" if value is None else str(value)
    return text if len(text) <= VALUE_LIMIT else text[: VALUE_LIMIT - 1] + "…"


def _change(change: StateChanged) -> Seen | None:
    """The change between two live values. A restored value turning live (a restart), an
    entity going offline or coming back, is no change."""
    old, new = change.old, change.new
    if old is None or old.status != "live" or new.status != "live":
        return None
    if old.value is None or new.value is None:
        return None
    return Seen(
        change.entity,
        old=old.value.model_dump(mode="json"),
        new=new.value.model_dump(mode="json"),
    )


class EntityTriggers:
    def __init__(self) -> None:
        self._states: dict[str, list[tuple[str, StateTrigger]]] = {}
        self._events: dict[str, list[tuple[str, EventTrigger]]] = {}

    def index(self, automations: Iterable[SavedAutomation]) -> None:
        """Index the state and event triggers of the automations that are switched on."""
        states: dict[str, list[tuple[str, StateTrigger]]] = {}
        events: dict[str, list[tuple[str, EventTrigger]]] = {}
        for automation in automations:
            if not automation.enabled:
                continue
            for trigger in automation.triggers:
                if isinstance(trigger, StateTrigger):
                    states.setdefault(trigger.entity, []).append((automation.id, trigger))
                elif isinstance(trigger, EventTrigger):
                    events.setdefault(trigger.entity, []).append((automation.id, trigger))
        self._states = states
        self._events = events

    def changed(self, change: StateChanged) -> list[Firing]:
        """Each automation the change fires, once."""
        if change.entity not in self._states:
            return []
        seen = _change(change)
        if seen is None:
            return []
        fired: dict[str, Firing] = {}
        for automation, trigger in self._states[change.entity]:
            if automation in fired:
                continue
            cause = _state_cause(trigger, seen)
            if cause is not None:
                fired[automation] = Firing(automation, cause[:CAUSE_LIMIT], seen)
        return list(fired.values())

    def emitted(self, emitted: EventEmitted) -> list[Firing]:
        """Each automation the event fires, once."""
        if emitted.entity not in self._events:
            return []
        type_id = emitted.event.type_id
        seen = Seen(emitted.entity, event=emitted.event.model_dump(mode="json"))
        fired: dict[str, Firing] = {}
        for automation, trigger in self._events[emitted.entity]:
            if automation in fired or trigger.event != type_id:
                continue
            if all(same(resolve(seen.event, path), value) for path, value in trigger.match.items()):
                cause = f"{emitted.entity} emitted {type_id}"
                fired[automation] = Firing(automation, cause[:CAUSE_LIMIT], seen)
        return list(fired.values())


def _state_cause(trigger: StateTrigger, seen: Seen) -> str | None:
    if trigger.field is None:
        return None if seen.old == seen.new else f"{seen.entity} changed"
    was, now = resolve(seen.old, trigger.field), resolve(seen.new, trigger.field)
    if same(was, now):
        return None
    if trigger.was is not None and not same(was, trigger.was):
        return None
    if trigger.to is not None and not same(now, trigger.to):
        return None
    cause = f"{seen.entity} {trigger.field}: {show(was)} → {show(now)}"
    if trigger.above is not None:
        line = trigger.above
        crossed = not _above(was, line) and _above(now, line)
        return f"{cause} (above {line:g})" if crossed else None
    if trigger.below is not None:
        line = trigger.below
        crossed = not _below(was, line) and _below(now, line)
        return f"{cause} (below {line:g})" if crossed else None
    return cause


# No number counts as below every line.
def _above(value: object, line: float) -> bool:
    n = number(value)
    return n is not None and n > line


def _below(value: object, line: float) -> bool:
    n = number(value)
    return n is None or n < line
