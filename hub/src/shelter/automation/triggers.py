"""State triggers, indexed by entity: which automations a change of an entity's value fires."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import EntityState

from shelter.automation.model import SavedAutomation, StateTrigger

CAUSE_LIMIT = 300  # the runs table's `cause` column
VALUE_LIMIT = 80


@dataclass(frozen=True, slots=True)
class Change:
    """A change of an entity's value: what trigger references are filled from."""

    entity: str
    old: Mapping[str, JsonValue]
    new: Mapping[str, JsonValue]


@dataclass(frozen=True, slots=True)
class StateFiring:
    automation: str  # its local id
    cause: str
    change: Change


def same(a: object, b: object) -> bool:
    """Equal, without True == 1."""
    return a == b and isinstance(a, bool) == isinstance(b, bool)


def show(value: object) -> str:
    if isinstance(value, bool):
        text = "true" if value else "false"
    else:
        text = "none" if value is None else str(value)
    return text if len(text) <= VALUE_LIMIT else text[: VALUE_LIMIT - 1] + "…"


def change_of(entity: str, old: EntityState | None, new: EntityState) -> Change | None:
    """The change between two live values. A value restored from the database turning live
    (a restart), an entity going offline or coming back, is no change."""
    if old is None or old.status != "live" or new.status != "live":
        return None
    if old.value is None or new.value is None:
        return None
    return Change(entity, old.value.model_dump(mode="json"), new.value.model_dump(mode="json"))


class StateTriggers:
    def __init__(self) -> None:
        self._by_entity: dict[str, list[tuple[str, StateTrigger]]] = {}

    def index(self, automations: Iterable[SavedAutomation]) -> None:
        """Index the state triggers of the automations that are switched on."""
        by_entity: dict[str, list[tuple[str, StateTrigger]]] = {}
        for automation in automations:
            if not automation.enabled:
                continue
            for trigger in automation.triggers:
                if isinstance(trigger, StateTrigger):
                    by_entity.setdefault(trigger.entity, []).append((automation.id, trigger))
        self._by_entity = by_entity

    def watches(self, entity: str) -> bool:
        return entity in self._by_entity

    def fired(self, change: Change) -> list[StateFiring]:
        """Each automation the change fires, once."""
        fired: dict[str, StateFiring] = {}
        for automation, trigger in self._by_entity.get(change.entity, ()):
            if automation in fired:
                continue
            cause = _cause(trigger, change)
            if cause is not None:
                fired[automation] = StateFiring(automation, cause[:CAUSE_LIMIT], change)
        return list(fired.values())


def _cause(trigger: StateTrigger, change: Change) -> str | None:
    if trigger.field is None:
        return None if change.old == change.new else f"{change.entity} changed"
    was, now = change.old.get(trigger.field), change.new.get(trigger.field)
    if same(was, now):
        return None
    if trigger.was is not None and not same(was, trigger.was):
        return None
    if trigger.to is not None and not same(now, trigger.to):
        return None
    return f"{change.entity} {trigger.field}: {show(was)} → {show(now)}"
