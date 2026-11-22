"""Markers for a settings form or an operation's arguments (§4.1).

Each marker goes in a field's `Annotated[...]` and adds one `x-shelter-*` key to the field's
JSON Schema; the hub compiles that schema into the form. A widget follows from the type.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from enum import Enum

from pydantic import GetJsonSchemaHandler, JsonValue
from pydantic.json_schema import JsonSchemaValue
from pydantic_core import CoreSchema

from shelter_core.errors import PluginContractError

__all__ = ["ADVANCED", "Group", "Labels", "Managed", "Multiline", "Suggest", "Unit"]

type _Choice = str | int | float | bool


class _Marker:
    __slots__ = ()

    def _keys(self) -> dict[str, JsonValue]:
        raise NotImplementedError

    def __get_pydantic_json_schema__(
        self, schema: CoreSchema, handler: GetJsonSchemaHandler
    ) -> JsonSchemaValue:
        # Beside a `$ref`, not inside its definition: the marker is this field's only.
        json_schema = handler(schema)
        json_schema.update(self._keys())
        return json_schema


@dataclass(frozen=True, slots=True)
class Group(_Marker):
    """Puts a field in a section of the form, titled `title`; `collapsed` starts it closed."""

    title: str
    collapsed: bool = False

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-group": {"title": self.title, "collapsed": self.collapsed}}


ADVANCED = Group("Advanced", collapsed=True)


@dataclass(frozen=True, slots=True)
class Multiline(_Marker):
    """A text that takes several lines; `code` shows it monospace."""

    code: bool = False

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-multiline": {"code": self.code}}


@dataclass(frozen=True, slots=True)
class Unit(_Marker):
    """The unit of a number, shown inside its input: `Unit("s")`."""

    symbol: str

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-unit": self.symbol}


@dataclass(frozen=True, slots=True, init=False)
class Labels(_Marker):
    """A label for each value of a choice: `Labels({"celsius": "°C"})`. An enum member is
    named by its value."""

    pairs: tuple[tuple[_Choice, str], ...]

    def __init__(self, labels: Mapping[_Choice | Enum, str]) -> None:
        pairs = tuple((_choice(value), label) for value, label in labels.items())
        object.__setattr__(self, "pairs", pairs)

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-labels": [{"value": v, "label": label} for v, label in self.pairs]}


def _choice(value: _Choice | Enum) -> _Choice:
    if not isinstance(value, Enum):
        return value
    inner: object = value.value
    if not isinstance(inner, str | int | float | bool):
        raise PluginContractError(f"{value!r}: a labelled enum member needs a plain value")
    return inner


@dataclass(frozen=True, slots=True)
class Suggest(_Marker):
    """The plugin suggests values for this text field from its suggestion `source`."""

    source: str

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-suggest": self.source}


@dataclass(frozen=True, slots=True)
class Managed(_Marker):
    """A top-level secret that the plugin's own flow sets (an OAuth refresh token, a TV's
    pairing key). The form shows whether it is set and offers to clear it."""

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-managed": True}
