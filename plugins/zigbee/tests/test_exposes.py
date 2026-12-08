import logging

import pytest
from pydantic import JsonValue
from shelter_core import InvalidArguments
from shelter_zigbee.exposes import (
    Definition,
    Expose,
    check_value,
    check_value_of,
    leaves,
    read_devices,
)
from z2m_double import fixture

LOG = logging.getLogger("test")


def exposes(name: str) -> list[Expose]:
    return Definition.model_validate(fixture(name).device["definition"]).exposes


def by_property(name: str, prop: str) -> list[Expose]:
    return [e for e in leaves(exposes(name)) if e.property == prop]


def test_a_device_list_leaves_out_a_device_that_does_not_read() -> None:
    payload = (
        b'[{"ieee_address": "0x1", "type": "Coordinator", "friendly_name": "Coordinator"},'
        b' {"ieee_address": "0x2", "type": "Router", "friendly_name": "Lamp"},'
        b' {"type": "EndDevice"}]'
    )

    assert [d.friendly_name for d in read_devices(payload, LOG)] == ["Coordinator", "Lamp"]
    assert read_devices(b"not json", LOG) == []


def test_a_specific_expose_gives_its_features_per_endpoint() -> None:
    properties = [e.property for e in leaves(exposes("two_gang_switch"))]

    assert properties[:2] == ["state_left", "state_right"]
    assert "power" in properties


@pytest.mark.parametrize(
    ("device", "prop", "good", "bad"),
    [
        ("metered_plug", "state", "TOGGLE", "on"),
        ("metered_plug", "power_outage_memory", False, 0),
        ("colour_bulb", "brightness", 254, 255),
        ("colour_bulb", "color_temp_startup", 65535, 600),
        ("colour_bulb", "effect", "breathe", "dance"),
        ("lock", "pin_code", {"user": 1, "pin_code": None}, {"user": "one"}),
        ("colour_bulb", "color", {"hue": 120, "saturation": 50}, {"x": "red"}),
    ],
)
def test_a_value_is_checked_against_its_expose(
    device: str, prop: str, good: JsonValue, bad: JsonValue
) -> None:
    found = by_property(device, prop)

    check_value_of(found, good)
    with pytest.raises(InvalidArguments):
        check_value_of(found, bad)


def test_a_list_is_checked_by_its_length_and_items() -> None:
    expose = Expose(
        type="list",
        property="schedule",
        item_type=Expose(type="numeric", value_min=0, value_max=10),
        length_max=2,
    )

    check_value(expose, [1, 2])
    with pytest.raises(InvalidArguments, match="at most 2"):
        check_value(expose, [1, 2, 3])
    with pytest.raises(InvalidArguments):
        check_value(expose, [11])
