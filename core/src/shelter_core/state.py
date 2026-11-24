"""An entity's state, and the markers that tie an operation's parameter to a state field."""

from dataclasses import dataclass
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, GetJsonSchemaHandler, TypeAdapter
from pydantic.json_schema import JsonSchemaValue
from pydantic_core import CoreSchema

from shelter_core.values import Range

# What an entity reports of itself.
type ReportedStatus = Literal["live", "offline"]
# The registry's: `restored` is the last live state from the database, not yet confirmed by
# the plugin.
type EntityStatus = Literal["live", "offline", "restored"]


class State(BaseModel):
    """Base class of an entity type's state. A field that is `None` means the device lacks
    it."""

    # By name too: `update` merges into a dump by field name.
    model_config: ClassVar[ConfigDict] = ConfigDict(
        frozen=True, extra="forbid", validate_by_name=True
    )


ONE_OF_KEY = "x-shelter-one-of"
WITHIN_KEY = "x-shelter-within"

_VALUES = TypeAdapter(tuple[object, ...])
_STRING = TypeAdapter(str)


@dataclass(frozen=True, slots=True)
class OneOf:
    """Parameter metadata: the allowed values are the target's state field `field`, a list
    of strings, or of values that each have an `id`.

    `effect: Annotated[str, OneOf("effects")]`
    """

    field: str

    def allowed(self, state: State) -> tuple[str, ...]:
        """The values `state` offers; none when its field is `None`."""
        values: object = getattr(state, self.field)
        if values is None:
            return ()
        return tuple(_id_of(value) for value in _VALUES.validate_python(values))

    def __get_pydantic_json_schema__(
        self, schema: CoreSchema, handler: GetJsonSchemaHandler
    ) -> JsonSchemaValue:
        json_schema = handler(schema)
        json_schema[ONE_OF_KEY] = self.field
        return json_schema


def _id_of(value: object) -> str:
    """A string is its own id; a value has an `id` field."""
    return _STRING.validate_python(value if isinstance(value, str) else getattr(value, "id", None))


@dataclass(frozen=True, slots=True)
class Within:
    """Parameter metadata: the value lies within the target's state field `field`, a `Range`.

    `color_temp: Annotated[int, Within("color_temp_range")]`
    """

    field: str

    def bounds(self, state: State) -> Range | None:
        """None when `state` has no range: the device lacks it."""
        bounds: object = getattr(state, self.field)
        return bounds if isinstance(bounds, Range) else None

    def __get_pydantic_json_schema__(
        self, schema: CoreSchema, handler: GetJsonSchemaHandler
    ) -> JsonSchemaValue:
        json_schema = handler(schema)
        json_schema[WITHIN_KEY] = self.field
        return json_schema
