import pytest
from shelter_zigbee.exposes import Description
from shelter_zigbee.mapping import entity_specs
from z2m_double import fixture, fixtures

type Expected = list[tuple[str, str, str, set[str]]]

EXPECTED: dict[str, Expected] = {
    "blind": [("cover", "cover", "Bedroom blind", {"state", "position"})],
    "colour_bulb": [
        (
            "light",
            "light",
            "Living room lamp",
            {"state", "brightness", "color_temp", "color", "effect", "power_on_behavior"},
        )
    ],
    "dimmer": [
        ("light", "light", "Hall bulb", {"state", "brightness", "effect", "power_on_behavior"})
    ],
    "door_sensor": [("sensor", "sensor", "Back door", {"contact"})],
    "leak_sensor": [("sensor", "sensor", "Bathroom leak", {"water_leak"})],
    "lock": [
        (
            "lock",
            "lock",
            "Front door",
            {"state", "lock_state", "action", "action_source_name", "action_user"},
        )
    ],
    "metered_plug": [
        (
            "switch",
            "switch",
            "Washing machine",
            {"state", "power", "energy", "voltage", "current"},
        )
    ],
    "motion_sensor": [
        ("sensor", "sensor", "Hall motion", {"temperature", "occupancy", "illuminance"})
    ],
    "radiator_valve": [
        (
            "climate",
            "climate",
            "Bedroom radiator",
            {
                "local_temperature",
                "occupied_heating_setpoint",
                "system_mode",
                "pi_heating_demand",
                "running_state",
            },
        )
    ],
    "remote": [("remote", "remote", "Bedside remote", {"action", "action_duration"})],
    "siren": [("siren", "siren", "Hall siren", {"warning"})],
    "two_gang_switch": [
        ("switch", "switch-left", "Kitchen switch left", {"state_left"}),
        ("switch", "switch-right", "Kitchen switch right", {"state_right"}),
        ("sensor", "sensor", "Kitchen switch", {"power", "energy"}),
        ("remote", "remote", "Kitchen switch", {"action"}),
    ],
    "water_valve": [("valve", "valve", "Garden valve", {"state", "position"})],
}


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_each_recorded_device_maps_to_its_entities(name: str) -> None:
    recorded = fixture(name)
    description = Description.model_validate(recorded.device)

    found = [(s.kind, s.local_id, s.name, set(s.properties)) for s in entity_specs(description)]

    assert found == [
        (kind, f"{recorded.ieee_address}-{suffix}", label, properties)
        for kind, suffix, label, properties in EXPECTED[name]
    ]


def test_every_fixture_is_expected() -> None:
    assert sorted(EXPECTED) == sorted(recorded.name for recorded in fixtures())


@pytest.mark.parametrize(
    "change", [{"definition": None}, {"supported": False}], ids=["not interviewed", "unsupported"]
)
def test_a_device_without_a_known_definition_maps_to_nothing(change: dict[str, object]) -> None:
    description = Description.model_validate(fixture("colour_bulb").device | change)

    assert entity_specs(description) == []


def test_two_of_a_kind_without_endpoints_are_numbered() -> None:
    device = fixture("metered_plug").device
    definition = device["definition"]
    assert isinstance(definition, dict)
    exposes = definition["exposes"]
    assert isinstance(exposes, list)
    twice = {**definition, "exposes": [exposes[0], exposes[0]]}
    description = Description.model_validate({**device, "definition": twice})

    specs = entity_specs(description)

    assert [(s.local_id.split("-", 1)[1], s.name) for s in specs] == [
        ("switch-1", "Washing machine 1"),
        ("switch-2", "Washing machine 2"),
    ]


@pytest.mark.parametrize(
    ("name", "kind", "extra"),
    [
        (
            "lock",
            "lock",
            {
                "type": "enum",
                "name": "door_state",
                "property": "door_state",
                "access": 1,
                "values": ["open", "closed"],
            },
        ),
        (
            "radiator_valve",
            "climate",
            {
                "type": "binary",
                "name": "window_open",
                "property": "window_open",
                "access": 1,
                "category": "diagnostic",
                "value_on": True,
                "value_off": False,
            },
        ),
    ],
)
def test_a_lock_takes_its_door_and_a_climate_its_open_window(
    name: str, kind: str, extra: dict[str, object]
) -> None:
    device = fixture(name).device
    definition = device["definition"]
    assert isinstance(definition, dict)
    exposes = definition["exposes"]
    assert isinstance(exposes, list)
    description = Description.model_validate(
        {**device, "definition": {**definition, "exposes": [*exposes, extra]}}
    )

    [spec] = [s for s in entity_specs(description) if s.kind == kind]

    assert extra["property"] in spec.properties
