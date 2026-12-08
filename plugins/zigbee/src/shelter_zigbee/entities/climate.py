from collections.abc import Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import Call, InvalidArguments, OneOf, Percent, State, Value, action

from shelter_zigbee.entities.measured import Measured
from shelter_zigbee.entities.part import choices, number, percent, text
from shelter_zigbee.exposes import Expose, check_value

TEMPERATURE = "local_temperature"
# A device has one of the two: the setpoint now, or the one while the room is occupied.
HEATING = ("occupied_heating_setpoint", "current_heating_setpoint")
COOLING = ("occupied_cooling_setpoint",)


class SetpointRange(Value):
    min: float
    max: float
    step: float | None = None


class ClimateState(State):
    local_temperature: float | None = Field(default=None, description="°C, in the room")
    heating_setpoint: float | None = Field(default=None, description="°C")
    cooling_setpoint: float | None = Field(default=None, description="°C")
    system_mode: str | None = Field(default=None, description="Such as off, heat, cool, auto")
    running_state: str | None = Field(default=None, description="idle, heat, cool or fan_only")
    preset: str | None = None
    fan_mode: str | None = None
    valve_position: Percent | None = Field(default=None, description="How far its valve opens")
    window_open: bool | None = Field(default=None, description="It sees an open window")
    heating_range: SetpointRange | None = Field(default=None, description="°C")
    cooling_range: SetpointRange | None = Field(default=None, description="°C")
    system_modes: list[str] = Field(default_factory=list[str])
    presets: list[str] = Field(default_factory=list[str])
    fan_modes: list[str] = Field(default_factory=list[str])
    measured: list[str] = Field(description="The fields `history` takes")


class Climate(Measured[ClimateState]):
    def read(self, values: Mapping[str, JsonValue]) -> ClimateState:
        window = self.value(values, "window_open")
        heating, cooling = self._setpoint(HEATING), self._setpoint(COOLING)
        return ClimateState(
            local_temperature=number(self.value(values, TEMPERATURE)),
            heating_setpoint=number(values.get(heating.property or "")) if heating else None,
            cooling_setpoint=number(values.get(cooling.property or "")) if cooling else None,
            system_mode=text(self.value(values, "system_mode")),
            running_state=text(self.value(values, "running_state")),
            preset=text(self.value(values, "preset")),
            fan_mode=text(self.value(values, "fan_mode")),
            valve_position=percent(self.value(values, "pi_heating_demand")),
            window_open=window if isinstance(window, bool) else None,
            heating_range=_range(heating),
            cooling_range=_range(cooling),
            system_modes=choices(self.spec.expose("system_mode")),
            presets=choices(self.spec.expose("preset")),
            fan_modes=choices(self.spec.expose("fan_mode")),
            measured=self.measured(),
        )

    def measured(self) -> list[str]:
        return [TEMPERATURE] if self.spec.expose(TEMPERATURE) is not None else []

    @action(
        "Change a thermostat. Only the given fields change: the heating or cooling setpoint "
        "in °C, within its range, the system mode, a preset or the fan mode.",
        guests=True,
    )
    async def set(
        self,
        heating_setpoint: float | None = None,
        cooling_setpoint: float | None = None,
        system_mode: Annotated[str, OneOf("system_modes")] | None = None,
        preset: Annotated[str, OneOf("presets")] | None = None,
        fan_mode: Annotated[str, OneOf("fan_modes")] | None = None,
    ) -> None:
        payload: dict[str, JsonValue] = {}
        for names, setpoint in ((HEATING, heating_setpoint), (COOLING, cooling_setpoint)):
            if setpoint is None:
                continue
            expose = self._setpoint(names)
            if expose is None or expose.property is None:
                raise InvalidArguments(f"{self.name} has no {names[0].replace('_', ' ')}")
            check_value(expose, setpoint)
            payload[expose.property] = setpoint
        modes = {"system_mode": system_mode, "preset": preset, "fan_mode": fan_mode}
        for name, value in modes.items():
            if value is not None:
                payload[self.needed(name)[0]] = value
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        await self.send(payload)

    def capture(self) -> Call | None:
        state = self.state
        args: dict[str, JsonValue] = {}
        if state.heating_setpoint is not None:
            args["heating_setpoint"] = state.heating_setpoint
        if state.cooling_setpoint is not None:
            args["cooling_setpoint"] = state.cooling_setpoint
        if state.system_mode is not None:
            args["system_mode"] = state.system_mode
        if not args:
            return None
        return Call(target=self.id, op="zigbee.climate.set", args=args)

    def _setpoint(self, names: tuple[str, ...]) -> Expose | None:
        for name in names:
            expose = self.spec.expose(name)
            if expose is not None:
                return expose
        return None


def _range(expose: Expose | None) -> SetpointRange | None:
    if expose is None or expose.value_min is None or expose.value_max is None:
        return None
    return SetpointRange(min=expose.value_min, max=expose.value_max, step=expose.value_step)
