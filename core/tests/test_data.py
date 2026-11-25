import pytest
from pydantic import BaseModel, TypeAdapter, ValidationError
from shelter_core import LocalText, Series, SeriesData, TableColumn, TableData


def test_series_data_says_its_kind_and_keeps_gaps() -> None:
    data = SeriesData(unit="cores", times=[0, 60], series=[Series(name="apps", values=[1, None])])

    assert data.model_dump() == {
        "kind": "series",
        "unit": "cores",
        "times": [0, 60],
        "series": [{"name": "apps", "values": [1, None]}],
    }


def test_table_data_says_its_kind_and_aligns_its_columns_to_the_start() -> None:
    table = TableData(
        columns=[TableColumn(key="name", label={"en": "Pod", "el": "Pod"})],
        rows=[{"name": "web", "restarts": 3, "cpu": 0.5, "node": None}],
    )

    assert table.model_dump()["kind"] == "table"
    assert table.columns[0].align == "start"


@pytest.mark.parametrize("model", [SeriesData, TableData, TableColumn], ids=lambda m: m.__name__)
def test_the_web_gets_every_field_as_required(model: type[BaseModel]) -> None:
    schema = model.model_json_schema(mode="serialization")

    assert set(schema["required"]) == set(schema["properties"])


def test_a_row_holds_only_plain_cells() -> None:
    with pytest.raises(ValidationError):
        TableData.model_validate({"columns": [], "rows": [{"name": ["web"]}]})


def test_local_text_is_one_string_or_one_per_locale() -> None:
    text = TypeAdapter[LocalText](LocalText)

    assert text.validate_python("Pod") == "Pod"
    per_locale = {"en": "Restarts", "el": "Επανεκκινήσεις"}
    assert text.validate_python(per_locale) == per_locale
    with pytest.raises(ValidationError):
        text.validate_python(3)
