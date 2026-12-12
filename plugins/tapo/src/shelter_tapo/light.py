from typing import Annotated

from pydantic import Field, JsonValue, TypeAdapter, model_validator
from shelter_core import (
    Call,
    Color,
    OneOf,
    Percent,
    Range,
    State,
    Value,
    Within,
    action,
)

from shelter_tapo.device import TapoDevice
from shelter_tapo.kasa_light import KasaLight, LightReading

# One call makes up to four requests; the strip's first one after a pause logs in again.
ACTION_TIMEOUT = 20.0


_FIELDS = TypeAdapter(dict[str, object])


class LightFeatures(Value):
    color: bool = Field(description="It takes a colour, besides white")


class LightState(State):
    on: bool
    brightness: Percent | None = None
    # Set in color mode; in white mode `color_temp` is set instead.
    color: Color | None = None
    color_temp: int | None = Field(default=None, description="Kelvin, in white mode")
    effect: str | None = Field(default=None, description="The running effect, if any")
    brightness_range: Range | None = None
    color_temp_range: Range | None = Field(default=None, description="Kelvin")
    effects: list[str] = Field(default_factory=list[str])
    features: LightFeatures

    @model_validator(mode="before")
    @classmethod
    def _without_presets(cls, data: object) -> object:
        # A state saved while it listed the device's colour presets still loads: the UI
        # offers its own light colours now.
        if not isinstance(data, dict):
            return data
        fields = _FIELDS.validate_python(data)
        fields.pop("colors", None)
        return fields


def light_state(reading: LightReading) -> LightState:
    return LightState(
        on=reading.on,
        brightness=reading.brightness,
        color=reading.color,
        color_temp=reading.color_temp,
        effect=reading.effect,
        brightness_range=reading.brightness_range,
        color_temp_range=reading.color_temp_range,
        effects=list(reading.effects),
        features=LightFeatures(color=reading.has_color),
    )


class Light(TapoDevice[LightState, KasaLight]):
    def __init__(self, local_id: str, name: str) -> None:
        # Everyone at home may switch the lights; an owner can hide one from guests.
        super().__init__(local_id, name, guests=True)

    def _state_of(self, device: KasaLight) -> LightState:
        return light_state(device.reading())

    @action(
        "Change a light. Only the given fields change: on/off, color (#rrggbb), "
        "brightness (0-100), color temperature in kelvin, or a built-in effect.",
        guests=True,
        timeout=ACTION_TIMEOUT,
    )
    async def set(
        self,
        on: bool | None = None,
        color: Color | None = None,
        brightness: Percent | None = None,
        color_temp: Annotated[
            int, Within("color_temp_range"), Field(description="Color temperature in kelvin")
        ]
        | None = None,
        effect: Annotated[str, OneOf("effects")] | None = None,
    ) -> None:
        async with self._lock:
            device = self._reachable()
            await device.change(
                on=on, color=color, brightness=brightness, color_temp=color_temp, effect=effect
            )
            await self._reread(device)

    @action(
        "Turn a light on if it is off, or off if it is on.", guests=True, timeout=ACTION_TIMEOUT
    )
    async def toggle(self) -> None:
        async with self._lock:
            device = self._reachable()
            await device.toggle()
            await self._reread(device)

    def capture(self) -> Call:
        state = self.state
        args: dict[str, JsonValue] = {"on": state.on}
        if state.on:
            if state.brightness is not None:
                args["brightness"] = state.brightness
            if state.effect:
                args["effect"] = state.effect
            elif state.color:
                args["color"] = state.color
            elif state.color_temp:
                args["color_temp"] = state.color_temp
        return Call(target=self.id, op="tapo.light.set", args=args)
