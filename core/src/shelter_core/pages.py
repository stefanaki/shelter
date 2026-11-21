"""Pages (§4.5): views a plugin's UI draws in the app's navigation, and the data its
queries return for charts and tables."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from pydantic import ConfigDict

from shelter_core.values import Value

# The languages the hub and its clients speak.
type Locale = Literal["en", "el"]

# Text shown to people: one string, or one per locale ({"en": "Memory", "el": "Μνήμη"}).
# `Text` in a page; `LocalText` in a query's result, which pydantic validates.
type Text = str | Mapping[str, str]
type LocalText = str | dict[str, str]


@dataclass(frozen=True, slots=True)
class Page:
    """A page drawn by the plugin UI's `page` slot. Its wire id is `<connection>.<id>`.

    `icon`: a Phosphor icon name in kebab-case (`flow-arrow`); the shell draws a default for
    a name it does not know. `guests`: guests see it too. It never widens what they see: a
    guest gets only the `entities` that are visible to guests, and every query of a guest
    page must be `guests=True`. `entities` are local ids. `queries` name the connection's
    `@query` methods; the UI calls them as operations.
    """

    id: str
    title: Text
    icon: str | None = None
    guests: bool = False
    entities: Sequence[str] = ()
    queries: Sequence[str] = ()


class Series(Value):
    """One named line of a chart."""

    name: str
    # One per `SeriesData.times`; None is a gap.
    values: list[float | None]


class SeriesData(Value):
    """Series sharing one time axis (unix seconds): a query's result for a chart."""

    # `kind` always reaches the web, so a UI can tell the results apart.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: Literal["series"] = "series"
    unit: str | None = None
    times: list[float]
    series: list[Series]


class TableColumn(Value):
    """A table's column: the rows' `key`, its heading and its alignment."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    key: str
    label: LocalText
    align: Literal["start", "end"] = "start"


class TableData(Value):
    """Rows keyed by column: a query's result for a table."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    kind: Literal["table"] = "table"
    columns: list[TableColumn]
    rows: list[dict[str, str | int | float | None]]
