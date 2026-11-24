"""An entity's state, and the markers that tie an operation's parameter to a state field."""

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict

# What an entity reports of itself.
type ReportedStatus = Literal["live", "offline"]
# The registry's: `restored` is the last live state from the database, not yet confirmed by
# the plugin.
type EntityStatus = Literal["live", "offline", "restored"]


class State(BaseModel):
    """Base class of an entity type's state. A field that is `None` means the device lacks
    it."""

    # By name too: `update` merges into a dump by field name.
    model_config = ConfigDict(frozen=True, extra="forbid", validate_by_name=True)


@dataclass(frozen=True, slots=True)
class OneOf:
    """Parameter metadata: the allowed values are the target's state field `field`, a list.

    `effect: Annotated[str, OneOf("effects")]`
    """

    field: str


@dataclass(frozen=True, slots=True)
class Within:
    """Parameter metadata: the value lies within the target's state field `field`, a `Range`.

    `color_temp: Annotated[int, Within("color_temp_range")]`
    """

    field: str
