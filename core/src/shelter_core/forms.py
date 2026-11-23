"""Markers for a settings form or an operation's arguments (§4.1).

Each marker goes in a field's `Annotated[...]` and adds one `x-shelter-*` key to the field's
JSON Schema; the hub compiles that schema into the form. A widget follows from the type.
"""

from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from enum import Enum

from pydantic import BaseModel, GetJsonSchemaHandler, JsonValue
from pydantic.json_schema import JsonSchemaValue
from pydantic_core import CoreSchema

from shelter_core.errors import PluginContractError

__all__ = [
    "ADVANCED",
    "Group",
    "Labels",
    "Managed",
    "Multiline",
    "Suggest",
    "SuggestRequest",
    "SuggestSource",
    "Suggestion",
    "Unit",
    "suggest_sources",
]

type _Choice = str | int | float | bool

_SUGGEST_KEY = "x-shelter-suggest"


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
    """The plugin suggests values for this text field: `Plugin(suggest={source: fn})` runs
    `fn` when the field's list opens."""

    source: str

    def _keys(self) -> dict[str, JsonValue]:
        return {_SUGGEST_KEY: self.source}


@dataclass(frozen=True, slots=True)
class SuggestRequest:
    """What a suggestion source is asked. `path`: the field's place in the settings, names
    and list indexes (`("outputs", 0, "sink")`). `draft`: the settings the form holds now,
    not validated, with a stored connection's secrets filled in."""

    path: tuple[str | int, ...]
    draft: Mapping[str, JsonValue]


@dataclass(frozen=True, slots=True)
class Suggestion:
    """A value the form offers for a field. `label` names it (else the value shows);
    `detail` is a second, muted line."""

    value: str
    label: str | None = None
    detail: str | None = None


type SuggestSource = Callable[[SuggestRequest], Awaitable[Sequence[Suggestion]]]


def suggest_sources(model: type[BaseModel]) -> frozenset[str] | None:
    """The sources that the `Suggest` markers in `model` name. Read from its JSON Schema, as
    the hub's form is: aliases, TypedDicts and recursive models count the same. None when
    pydantic cannot write the schema; the hub's form is then one JSON field, without
    suggestions."""
    try:
        schema = model.model_json_schema()
    except Exception:
        return None
    return frozenset(_sources(schema))


def _sources(schema: JsonValue) -> set[str]:
    if isinstance(schema, list):
        return {source for item in schema for source in _sources(item)}
    if not isinstance(schema, dict):
        return set()
    source = schema.get(_SUGGEST_KEY)
    found = {source} if isinstance(source, str) else set[str]()
    for value in schema.values():
        found |= _sources(value)
    return found


@dataclass(frozen=True, slots=True)
class Managed(_Marker):
    """A top-level secret that the plugin's own flow sets (an OAuth refresh token, a TV's
    pairing key). The form shows whether it is set and offers to clear it."""

    def _keys(self) -> dict[str, JsonValue]:
        return {"x-shelter-managed": True}
