from collections.abc import Mapping
from typing import Literal

from pydantic import Field, JsonValue
from shelter_core import Event, State

from shelter_zigbee.entities.measured import Measured
from shelter_zigbee.entities.part import is_on, number, text
from shelter_zigbee.exposes import Description
from shelter_zigbee.history import Readings
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec

type DetectionKind = Literal[
    "motion", "presence", "moving", "contact", "leak", "water", "rain", "noise", "smoke",
    "gas", "co", "sos", "tamper", "test", "vibration", "tilt", "alarm", "alarm_1", "alarm_2",
]  # fmt: skip

DETECTIONS: dict[str, DetectionKind] = {
    "occupancy": "motion",
    "presence": "presence",
    "moving": "moving",
    "contact": "contact",
    "water_leak": "leak",
    "water": "water",
    "rain": "rain",
    "noise_detected": "noise",
    "smoke": "smoke",
    "gas": "gas",
    "carbon_monoxide": "co",
    "sos": "sos",
    "tamper": "tamper",
    "test": "test",
    "vibration": "vibration",
    "tilt": "tilt",
    "alarm": "alarm",
    "alarm_1": "alarm_1",
    "alarm_2": "alarm_2",
}
TEXTS = frozenset({"brightness_state"})


class Detected(Event):
    kind: DetectionKind


class Cleared(Event):
    kind: DetectionKind


class SensorState(State):
    # environment
    temperature: float | None = Field(default=None, description="°C")
    humidity: float | None = Field(default=None, description="%")
    pressure: float | None = Field(default=None, description="hPa")
    illuminance: float | None = Field(default=None, description="lx")
    illuminance_raw: float | None = None
    brightness_state: str | None = Field(default=None, description="low, middle, high or strong")
    soil_moisture: float | None = Field(default=None, description="%")
    rain: bool | None = None
    noise: float | None = Field(default=None, description="dBA")
    noise_detected: bool | None = None
    flow: float | None = None
    volume_flow_rate: float | None = Field(default=None, description="m³/h")
    # air quality
    co2: float | None = Field(default=None, description="ppm")
    eco2: float | None = Field(default=None, description="ppm")
    co: float | None = Field(default=None, description="ppm")
    voc: float | None = Field(default=None, description="µg/m³")
    aqi: float | None = None
    pm1: float | None = Field(default=None, description="µg/m³")
    pm25: float | None = Field(default=None, description="µg/m³")
    pm10: float | None = Field(default=None, description="µg/m³")
    hcho: float | None = Field(default=None, description="mg/m³")
    formaldehyd: float | None = Field(default=None, description="mg/m³")
    # safety and alarm
    smoke: bool | None = None
    gas: bool | None = None
    carbon_monoxide: bool | None = None
    water_leak: bool | None = None
    water: bool | None = None
    sos: bool | None = None
    tamper: bool | None = None
    test: bool | None = None
    vibration: bool | None = None
    tilt: bool | None = None
    alarm: bool | None = None
    alarm_1: bool | None = None
    alarm_2: bool | None = None
    # presence, motion, contact, orientation
    occupancy: bool | None = None
    occupancy_level: float | None = None
    presence: bool | None = None
    contact: bool | None = Field(default=None, description="True while closed")
    moving: bool | None = None
    x_axis: float | None = None
    y_axis: float | None = None
    z_axis: float | None = None
    # energy and metering
    power: float | None = Field(default=None, description="W")
    power_phase_b: float | None = Field(default=None, description="W")
    power_phase_c: float | None = Field(default=None, description="W")
    power_factor: float | None = None
    power_factor_phase_b: float | None = None
    power_factor_phase_c: float | None = None
    power_apparent: float | None = Field(default=None, description="VA")
    power_apparent_phase_b: float | None = Field(default=None, description="VA")
    power_apparent_phase_c: float | None = Field(default=None, description="VA")
    power_reactive: float | None = Field(default=None, description="var")
    power_reactive_phase_b: float | None = Field(default=None, description="var")
    power_reactive_phase_c: float | None = Field(default=None, description="var")
    voltage: float | None = Field(default=None, description="V")
    voltage_phase_b: float | None = Field(default=None, description="V")
    voltage_phase_c: float | None = Field(default=None, description="V")
    current: float | None = Field(default=None, description="A")
    current_phase_b: float | None = Field(default=None, description="A")
    current_phase_c: float | None = Field(default=None, description="A")
    current_neutral: float | None = Field(default=None, description="A")
    ac_frequency: float | None = Field(default=None, description="Hz")
    energy: float | None = Field(default=None, description="kWh")
    produced_energy: float | None = Field(default=None, description="kWh")
    energy_produced: float | None = Field(default=None, description="kWh")
    energy_tier_1: float | None = Field(default=None, description="kWh")
    energy_tier_2: float | None = Field(default=None, description="kWh")
    produced_energy_tier_1: float | None = Field(default=None, description="kWh")
    produced_energy_tier_2: float | None = Field(default=None, description="kWh")
    fields: list[str] = Field(description="The fields the device has")
    measured: list[str] = Field(description="The fields `history` takes")


class Sensor(Measured[SensorState], events=[Detected, Cleared]):
    def __init__(
        self, spec: EntitySpec, description: Description, link: Link, readings: Readings
    ) -> None:
        super().__init__(spec, description, link, readings)
        # Whether each detection is on, since the first message of this start.
        self._detected: dict[str, bool] = {}

    def read(self, values: Mapping[str, JsonValue]) -> SensorState:
        names = self._names()
        found: dict[str, object] = {"fields": names, "measured": self.measured()}
        for name in names:
            value = self.value(values, name)
            if name in DETECTIONS:
                # As Zigbee2MQTT says it: a contact is true while closed.
                found[name] = value if isinstance(value, bool) else None
            elif name in TEXTS:
                found[name] = text(value)
            else:
                found[name] = number(value)
        return SensorState.model_validate(found)

    def measured(self) -> list[str]:
        # By type: an IAS zone's `pressure` is a binary, unlike the numeric preset.
        numeric = (e.name for e in self.spec.exposes if e.name is not None and e.type == "numeric")
        return list(dict.fromkeys(numeric))

    def show(self, values: Mapping[str, JsonValue], available: bool | None) -> None:
        super().show(values, available)
        if available is not False:
            self._detect(values)

    def _detect(self, values: Mapping[str, JsonValue]) -> None:
        for name in self._names():
            kind = DETECTIONS.get(name)
            if kind is None:
                continue
            # By the expose's own on value: a contact is on while open.
            now = is_on(self.spec.expose(name), self.value(values, name))
            if now is None:
                continue
            was = self._detected.get(name)
            self._detected[name] = now
            if was is not None and now != was:
                self.emit(Detected(kind=kind) if now else Cleared(kind=kind))

    def _names(self) -> list[str]:
        """Its exposes' names, each once: two endpoints may measure one thing."""
        return list(dict.fromkeys(e.name for e in self.spec.exposes if e.name is not None))
