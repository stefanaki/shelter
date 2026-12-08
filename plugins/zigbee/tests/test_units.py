import pytest
from shelter_zigbee.units import (
    hex_of_hs,
    hex_of_xy,
    kelvin_of,
    level_of,
    mireds_of,
    percent_of,
)


def test_kelvin_and_mireds_convert_both_ways() -> None:
    assert kelvin_of(250) == 4000
    assert mireds_of(4000) == 250
    assert kelvin_of(500) == 2000
    assert mireds_of(kelvin_of(153)) == 153


def test_brightness_is_a_percentage_of_the_level() -> None:
    assert percent_of(254) == 100
    assert percent_of(180) == 71
    assert level_of(50) == 127
    assert level_of(100) == 254
    assert percent_of(level_of(71)) == 71
    assert percent_of(300) == 100


@pytest.mark.parametrize(
    ("x", "y", "expected"),
    [
        (0.64, 0.33, "#ff0000"),
        (0.30, 0.60, "#00ff00"),
        (0.15, 0.06, "#0000ff"),
        (0.3127, 0.3290, "#ffffff"),
    ],
)
def test_an_xy_colour_is_its_srgb_colour_at_full_brightness(
    x: float, y: float, expected: str
) -> None:
    assert hex_of_xy(x, y) == expected


def test_hue_and_saturation_give_their_colour() -> None:
    assert hex_of_hs(0, 100) == "#ff0000"
    assert hex_of_hs(120, 50) == "#80ff80"
    assert hex_of_hs(0, 0) == "#ffffff"
