"""What automations are made of. One without triggers is a scene (D14); any trigger fires it
(D18).

The store keeps these shapes, the editor sends them and the agent fills them in, so the
descriptions are written for the model.
"""

import re
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from shelter_core import Call

type Day = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DAYS: tuple[Day, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
HHMM = Annotated[
    str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="Local time, HH:MM (24 h)")
]
type Scalar = str | int | float | bool  # a value in an entity's state
PATH = r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*"
PATH_HELP = (
    "A key of the entity's state (e.g. on), or a dotted path into it "
    "(e.g. current.temperature, daily.0.precip_prob)"
)
Path = Annotated[str, Field(pattern=f"^{PATH}$")]
# Not NaN or infinity, which JSON stores as null; not true, which is no number.
Line = Annotated[float, Field(allow_inf_nan=False, strict=True)]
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


def _total_delay(steps: list[Call | Delay]) -> list[Call | Delay]:
    if sum(s.delay for s in steps if isinstance(s, Delay)) > MAX_TOTAL_DELAY:
        raise ValueError(f"the waits add up to more than {MAX_TOTAL_DELAY:g} s")
    return steps


Steps = Annotated[
    list[Call | Delay],
    AfterValidator(_total_delay),
    Field(
        min_length=1,
        max_length=MAX_STEPS,
        description="In order: {target, op, args} with an entity or connection id, an "
        "operation id and its arguments as for its tool, or {delay: seconds}",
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
    """When one field of an entity's state changes (e.g. lgtv.tv `on` to false), or a number
    crosses a line (e.g. weather.home `rain_peak_mm` above 4). Without `field`, any change
    of its state."""

    kind: Literal["state"]
    entity: str = Field(description="Entity id, e.g. lgtv.tv")
    field: Path | None = Field(default=None, description=PATH_HELP)
    was: Scalar | None = Field(default=None, description="Only when it changes from this")
    to: Scalar | None = Field(default=None, description="Only when it changes to this")
    above: Line | None = Field(
        default=None,
        description="Only when the number rises above this: from this or less (or no "
        "number) to more. It fires again only after the value has gone back",
    )
    below: Line | None = Field(
        default=None,
        description="Only when the number falls below this: from this or more to less, or "
        "to no number. It fires again only after the value has gone back",
    )

    @model_validator(mode="after")
    def _line(self) -> Self:
        if self.above is None and self.below is None:
            return self
        if self.above is not None and self.below is not None:
            raise ValueError("give above or below, not both")
        if self.was is not None or self.to is not None:
            raise ValueError("give above or below, or was and to, not both kinds")
        if self.field is None:
            raise ValueError("above and below need a field that holds a number")
        return self


class EventTrigger(_Def):
    """When an entity emits an event (e.g. a button's press), and only one whose fields
    match, if given."""

    kind: Literal["event"]
    entity: str = Field(description="Entity id, e.g. hue.button")
    event: str = Field(description="Event type id, e.g. hue.pressed")
    match: dict[Path, Scalar] = Field(
        default_factory=dict[Path, Scalar],
        description="Only when each field of the event, a key or a dotted path into it, has "
        "this value",
    )


Trigger = Annotated[
    TimeTrigger | SunTrigger | StateTrigger | EventTrigger, Field(discriminator="kind")
]
Triggers = Annotated[
    list[Trigger],
    Field(max_length=MAX_TRIGGERS, description="Any one fires it; none makes it a scene"),
]


# -- conditions -----------------------------------------------------------------------


class StateCondition(_Def):
    """A field of an entity's state compared to a value."""

    kind: Literal["state"]
    entity: str = Field(description="Entity id, e.g. tapo.lamp")
    field: Path = Field(description=PATH_HELP)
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
