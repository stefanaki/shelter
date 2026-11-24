"""What saving checks: that an automation can run as saved."""

from collections.abc import Sequence
from dataclasses import replace

from shelter_core import Call, Hub, InvalidArguments, NotFound

from shelter_automation.events import events_of, has_field
from shelter_automation.model import (
    Condition,
    Delay,
    EventTrigger,
    StateCondition,
    StateTrigger,
    SunCondition,
    SunTrigger,
    Trigger,
)
from shelter_automation.references import reaches
from shelter_automation.steps import refusal


def check(
    hub: Hub,
    *,
    located: bool,
    triggers: Sequence[Trigger],
    conditions: Sequence[Condition],
    steps: Sequence[Call | Delay],
) -> None:
    """Raises `InvalidArguments` for what cannot run."""
    if conditions and not triggers:
        raise InvalidArguments("conditions need a trigger: a scene runs only when asked")
    sun = any(isinstance(t, SunTrigger) for t in triggers) or any(
        isinstance(c, SunCondition) for c in conditions
    )
    if sun and not located:
        raise InvalidArguments(
            "sunrise and sunset need the home's location: set latitude and longitude in the "
            "automations connection's settings"
        )
    for n, trigger in enumerate(triggers, 1):
        if isinstance(trigger, StateTrigger):
            _check_entity(hub, trigger.entity, trigger.field, f"trigger {n}")
        elif isinstance(trigger, EventTrigger):
            _check_event(hub, trigger, f"trigger {n}")
    for n, condition in enumerate(conditions, 1):
        if isinstance(condition, StateCondition):
            _check_entity(hub, condition.entity, condition.field, f"condition {n}")
    _check_steps(hub, steps)


def _check_entity(hub: Hub, entity: str, field: str | None, where: str) -> None:
    # The registry keeps the state of an entity whose connection is down, so that one passes.
    state = hub.state(entity)
    if state is None:
        raise InvalidArguments(f"{where}: no entity {entity!r}")
    if (
        field is not None
        and state.value is not None
        and not reaches(state.value.model_dump(mode="json"), field)
    ):
        raise InvalidArguments(f"{where}: {entity} has no field {field!r}")


def _check_event(hub: Hub, trigger: EventTrigger, where: str) -> None:
    info = next((e for e in hub.entities() if e.id == trigger.entity), None)
    if info is None:
        # The hub door lists no entity of a disabled connection, but keeps its state: such
        # an entity passes, as a step's target that is down does.
        if hub.state(trigger.entity) is None:
            raise InvalidArguments(f"{where}: no entity {trigger.entity!r}")
        return
    event = events_of(hub.catalog, info.types).get(trigger.event)
    if event is None:
        raise InvalidArguments(f"{where}: {trigger.entity} emits no event {trigger.event!r}")
    for field in trigger.match:
        if not has_field(event.schema, field):
            raise InvalidArguments(f"{where}: {trigger.event} has no field {field!r}")


def _check_steps(hub: Hub, steps: Sequence[Call | Delay]) -> None:
    catalog = hub.catalog
    for n, step in enumerate(steps, 1):
        if isinstance(step, Delay):
            continue
        where = f"step {n} ({step.op})"
        try:
            spec = catalog.spec(step.op)
        except NotFound:
            raise InvalidArguments(f"{where}: no such operation") from None
        if (why := refusal(spec)) is not None:
            raise InvalidArguments(f"{where}: {why}")
        try:
            catalog.validate(step)
        except InvalidArguments as err:
            # The editor opens this step with each issue on its field.
            at = ("steps", n - 1, "args")
            placed = [replace(issue, loc=(*at, *issue.loc)) for issue in err.issues]
            raise InvalidArguments(f"step {n}: {err}", placed) from None
        except NotFound as err:
            raise InvalidArguments(f"step {n}: {err}") from None
