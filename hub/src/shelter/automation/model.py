"""What automations are made of (§6.1). One without triggers is a scene (D14); any trigger
fires it (D18).

These shapes are stored in the database, sent by the editor and filled in by the agent
(`automation.save`), so the descriptions are written for the model.
"""

import re
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from shelter_core import Step

type Day = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DAYS: tuple[Day, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
HHMM = Annotated[
    str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="Local time, HH:MM (24 h)")
]
type Scalar = str | int | float | bool  # a value in an entity's state
Days = Annotated[
    list[Day], Field(min_length=1, description="Days it applies; all week when left out")
]
MAX_DELAY = 600.0
# Well inside a run's deadline (`Automations.run_seconds`), which also bounds the calls.
MAX_TOTAL_DELAY = 1800.0
MAX_STEPS = 50
MAX_TRIGGERS = 10
MAX_CONDITIONS = 10


class _Def(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


# -- steps ----------------------------------------------------------------------------


class Delay(_Def):
    delay: Annotated[float, Field(gt=0, le=MAX_DELAY, description="Seconds to wait")]


def _total_delay(steps: list[Step | Delay]) -> list[Step | Delay]:
    if sum(s.delay for s in steps if isinstance(s, Delay)) > MAX_TOTAL_DELAY:
        raise ValueError(f"the waits add up to more than {MAX_TOTAL_DELAY:g} s")
    return steps


Steps = Annotated[
    list[Step | Delay],
    AfterValidator(_total_delay),
    Field(
        min_length=1,
        max_length=MAX_STEPS,
        description="In order: {op, args} with an operation id and its arguments as for its "
        "tool, or {delay: seconds}",
    ),
]


# -- triggers -------------------------------------------------------------------------


class TimeTrigger(_Def):
    """At a time of day."""

    kind: Literal["time"]
    at: HHMM
    days: Days = list(DAYS)


class SunTrigger(_Def):
    """At sunrise or sunset, optionally some minutes before (negative) or after."""

    kind: Literal["sun"]
    event: Literal["sunrise", "sunset"]
    offset: Annotated[int, Field(ge=-240, le=240, description="Minutes; -30 is 30 before")] = 0
    days: Days = list(DAYS)


class StateTrigger(_Def):
    """When one field of an entity's value changes (e.g. lgtv.tv `on` to false). Without
    `field`, any change of its value."""

    kind: Literal["state"]
    entity: str = Field(description="Entity id, e.g. lgtv.tv")
    field: str | None = Field(default=None, description="A key of the entity's value, e.g. on")
    was: Scalar | None = Field(default=None, description="Only when it changes from this")
    to: Scalar | None = Field(default=None, description="Only when it changes to this")


Trigger = Annotated[TimeTrigger | SunTrigger | StateTrigger, Field(discriminator="kind")]
Triggers = Annotated[
    list[Trigger],
    Field(max_length=MAX_TRIGGERS, description="Any one fires it; none makes it a scene"),
]


# -- conditions -----------------------------------------------------------------------


class StateCondition(_Def):
    """An entity's value field compared to a value."""

    kind: Literal["state"]
    entity: str = Field(description="Entity id, e.g. tapo.lamp")
    field: str
    op: Literal["is", "is_not", "above", "below"] = "is"
    value: Scalar


class TimeCondition(_Def):
    """Between two times of day (may cross midnight), on some days."""

    kind: Literal["time"]
    after: HHMM | None = None
    before: HHMM | None = None
    days: Days = list(DAYS)

    @model_validator(mode="after")
    def _limits(self) -> Self:
        if self.after is None and self.before is None and set(self.days) == set(DAYS):
            raise ValueError("give after, before or fewer days")
        return self


class SunCondition(_Def):
    """The sun is up (between sunrise and sunset) or down."""

    kind: Literal["sun"]
    sun: Literal["up", "down"]


Condition = Annotated[StateCondition | TimeCondition | SunCondition, Field(discriminator="kind")]
Conditions = Annotated[
    list[Condition], Field(max_length=MAX_CONDITIONS, description="All must hold")
]

# -- automations ----------------------------------------------------------------------

Name = Annotated[str, Field(min_length=1, max_length=60)]


class SavedAutomation(_Def):
    """When any trigger fires and every condition holds, run the steps in order. Without
    triggers it is a scene: it runs only when asked."""

    id: str
    name: Name
    enabled: bool = True
    triggers: Triggers = Field(default_factory=list[Trigger])
    conditions: Conditions = Field(default_factory=list[Condition])
    steps: Steps

    @property
    def scene(self) -> bool:
        return not self.triggers


def slug(name: str, taken: set[str]) -> str:
    """An entity local id from a name: "Movie night" -> movie_night. A name that does not
    start with a Latin letter gets `automation_<n>`."""
    base = re.sub(r"[^a-z0-9]+", "_", name.casefold()).strip("_")[:40]
    if not base or not base[0].isalpha():
        base = ""
    if base and base not in taken:
        return base
    stem = base or "automation"
    n = 2 if base else 1
    while f"{stem}_{n}" in taken:
        n += 1
    return f"{stem}_{n}"
