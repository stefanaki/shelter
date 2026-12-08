from collections import Counter
from dataclasses import dataclass
from typing import Literal

from shelter_zigbee.exposes import Description, Expose, is_action, settable

type Kind = Literal[
    "light", "switch", "cover", "lock", "climate", "fan", "valve", "siren", "sensor", "remote"
]

# Zigbee2MQTT's specific exposes (inventory 1.4), each the kind of its entity.
SPECIFIC_KINDS: dict[str, Kind] = {
    "light": "light",
    "switch": "switch",
    "cover": "cover",
    "lock": "lock",
    "climate": "climate",
    "fan": "fan",
}
# What a light shows: its own features and two exposes beside it (inventory 2.1). The rest,
# such as `color_temp_startup` and `level_config`, are the device's settings.
LIGHT_FEATURES = frozenset({"state", "brightness", "color_temp", "color_xy", "color_hs"})
LIGHT_EXTRAS = frozenset({"effect", "power_on_behavior"})
METERING = frozenset({"power", "energy", "voltage", "current"})
# Beside a lock and a climate: the door it locks, and the window a thermostat sees open
# (inventory 3.12, 3.14).
LOCK_DOOR = "door_state"
CLIMATE_WINDOW = "window_open"
# Inventory 3.15; a water valve's `state` is OPEN or CLOSE.
VALVE = frozenset({"state", "position", "valve_state", "dry"})
VALVE_OPEN = "OPEN"
SIREN = "warning"
# Measurements and detections, inventory 3.1-3.5, with the IAS zone's alarms.
SENSOR = frozenset(
    {
        # environment
        "temperature", "humidity", "pressure", "illuminance", "illuminance_raw",
        "brightness_state", "soil_moisture", "rain", "noise", "noise_detected", "flow",
        "volume_flow_rate",
        # air quality
        "co2", "eco2", "co", "voc", "aqi", "pm1", "pm25", "pm10", "hcho", "formaldehyd",
        # safety and alarm
        "smoke", "gas", "carbon_monoxide", "water_leak", "water", "sos", "tamper", "test",
        "vibration", "tilt", "alarm", "alarm_1", "alarm_2",
        # presence, motion, contact, orientation
        "occupancy", "occupancy_level", "presence", "contact", "moving", "x_axis", "y_axis",
        "z_axis",
        # energy and metering
        "power", "power_phase_b", "power_phase_c", "power_factor", "power_factor_phase_b",
        "power_factor_phase_c", "power_apparent", "power_apparent_phase_b",
        "power_apparent_phase_c", "power_reactive", "power_reactive_phase_b",
        "power_reactive_phase_c", "voltage", "voltage_phase_b", "voltage_phase_c", "current",
        "current_phase_b", "current_phase_c", "current_neutral", "ac_frequency", "energy",
        "produced_energy", "energy_produced", "energy_tier_1", "energy_tier_2",
        "produced_energy_tier_1", "produced_energy_tier_2",
    }
)  # fmt: skip


@dataclass(frozen=True, slots=True)
class EntitySpec:
    kind: Kind
    local_id: str
    name: str
    endpoint: str | None
    exposes: tuple[Expose, ...]

    @property
    def properties(self) -> frozenset[str]:
        return frozenset(e.property for e in self.exposes if e.property)

    def expose(self, name: str) -> Expose | None:
        """The expose of that name, such as `brightness`, whatever its endpoint."""
        return next((e for e in self.exposes if e.name == name), None)


@dataclass(frozen=True, slots=True)
class _Found:
    kind: Kind
    endpoint: str | None
    exposes: tuple[Expose, ...]


def entity_specs(description: Description) -> list[EntitySpec]:
    """No specs for a device without a definition: Zigbee2MQTT has not interviewed it, or does
    not support it."""
    definition = description.definition
    if definition is None or not description.supported:
        return []
    specifics = [e for e in definition.exposes if e.type in SPECIFIC_KINDS]
    generics = [e for e in definition.exposes if e.type not in SPECIFIC_KINDS and e.property]
    found = [_specific(e, generics, len(specifics)) for e in specifics]
    taken = [e for f in found for e in f.exposes]
    rest = [e for e in generics if e not in taken]
    found.extend(_generic(rest))
    return _named(description, found)


def _specific(expose: Expose, generics: list[Expose], count: int) -> _Found:
    kind = SPECIFIC_KINDS[expose.type]
    features = [f for f in expose.features if f.property]
    match kind:
        case "light":
            own = [f for f in features if f.name in LIGHT_FEATURES]
            beside = [
                e for e in generics if e.name in LIGHT_EXTRAS and e.endpoint == expose.endpoint
            ]
        case "switch":
            own = features
            # A meter without an endpoint is the device's: a switch's only when it is the
            # one specific expose, else a sensor's.
            beside = [
                e
                for e in generics
                if _is_meter(e)
                and (count == 1 or (e.endpoint is not None and e.endpoint == expose.endpoint))
            ]
        case "lock":
            own = features
            beside = [e for e in generics if is_action(e.property or "") or e.name == LOCK_DOOR]
        case "climate":
            own = features
            beside = [e for e in generics if e.name == CLIMATE_WINDOW and not settable(e)]
        case _:
            own = features
            beside = []
    return _Found(kind, expose.endpoint, (*own, *beside))


def _generic(exposes: list[Expose]) -> list[_Found]:
    found: list[_Found] = []
    valve = [e for e in exposes if e.name in VALVE]
    if any(e.name == "state" and e.value_on == VALVE_OPEN for e in valve):
        found.append(_Found("valve", None, tuple(valve)))
        exposes = [e for e in exposes if e not in valve]
    siren = [e for e in exposes if e.name == SIREN]
    if siren:
        found.append(_Found("siren", None, tuple(siren)))
    sensor = [e for e in exposes if e.name in SENSOR and not settable(e) and e.category is None]
    if sensor:
        found.append(_Found("sensor", None, tuple(sensor)))
    actions = [e for e in exposes if is_action(e.property or "")]
    if actions:
        found.append(_Found("remote", None, tuple(actions)))
    return found


def _is_meter(expose: Expose) -> bool:
    return expose.name in METERING and expose.category is None and not settable(expose)


def _named(description: Description, found: list[_Found]) -> list[EntitySpec]:
    """`<ieee>-<kind>`, with the endpoint (or a number) when the device has more than one of
    a kind. Entity ids take no dots."""
    counts = Counter(f.kind for f in found)
    seen: Counter[str] = Counter()
    specs: list[EntitySpec] = []
    for f in found:
        seen[f.kind] += 1
        local_id = f"{description.ieee_address}-{f.kind}"
        name = description.friendly_name
        if counts[f.kind] > 1:
            label = f.endpoint or str(seen[f.kind])
            local_id = f"{local_id}-{label}"
            name = f"{name} {label}"
        elif f.endpoint is not None:
            local_id = f"{local_id}-{f.endpoint}"
        specs.append(EntitySpec(f.kind, local_id, name, f.endpoint, f.exposes))
    return specs
