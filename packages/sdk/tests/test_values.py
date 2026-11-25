import pytest
from pydantic import BaseModel, ValidationError
from shelter_core import Color, Percent, Range, Timestamp


class Lamp(BaseModel):
    brightness: Percent = 0
    color: Color = "#000000"
    seen: Timestamp = 0.0
    color_temp_range: Range | None = None


def test_a_range_is_two_bounds_low_first() -> None:
    lamp = Lamp.model_validate({"color_temp_range": {"min": 2500, "max": 6500}})
    assert lamp.color_temp_range == Range(min=2500, max=6500)


def test_a_range_of_one_value_is_allowed() -> None:
    assert Range(min=5, max=5).max == 5


def test_a_range_with_its_bounds_swapped_is_refused() -> None:
    with pytest.raises(ValidationError, match="min"):
        Range(min=6500, max=2500)


@pytest.mark.parametrize("value", [{"brightness": 101}, {"brightness": -1}, {"color": "red"}])
def test_percent_and_color_are_checked(value: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        Lamp.model_validate(value)


def test_timestamp_is_described_as_epoch_seconds() -> None:
    schema = Lamp.model_json_schema()
    assert schema["$defs"]["Timestamp"]["description"] == "Epoch seconds"
