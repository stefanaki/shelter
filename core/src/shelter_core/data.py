"""What a `@query` returns for a plugin page to draw: series for a chart, rows for a table."""

from typing import ClassVar, Literal

from pydantic import ConfigDict

from shelter_core.values import Value

# Text shown to people: one string, or one per locale ({"en": "Memory", "el": "Μνήμη"}).
type LocalText = str | dict[str, str]

# `kind` and the other defaults always reach the web, so a UI can tell the results apart.
_ALL_SENT = ConfigDict(json_schema_serialization_defaults_required=True)


class Series(Value):
    """One named line of a chart."""

    name: str
    # One per `SeriesData.times`; None is a gap.
    values: list[float | None]


class SeriesData(Value):
    """Series sharing one time axis (unix seconds): a query's result for a chart."""

    model_config: ClassVar[ConfigDict] = _ALL_SENT

    kind: Literal["series"] = "series"
    unit: str | None = None
    times: list[float]
    series: list[Series]


class TableColumn(Value):
    """A table's column: the rows' `key`, its heading and its alignment."""

    model_config: ClassVar[ConfigDict] = _ALL_SENT

    key: str
    label: LocalText
    align: Literal["start", "end"] = "start"


class TableData(Value):
    """Rows keyed by column: a query's result for a table."""

    model_config: ClassVar[ConfigDict] = _ALL_SENT

    kind: Literal["table"] = "table"
    columns: list[TableColumn]
    rows: list[dict[str, str | int | float | None]]
