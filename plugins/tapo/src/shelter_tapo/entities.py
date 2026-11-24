"""The light entity, `tapo.light`: on or off, brightness, white or colour, and effects."""

import asyncio
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import (
    Call,
    Color,
    Entity,
    OneOf,
    OperationFailed,
    Percent,
    Range,
    State,
    Value,
    Within,
    action,
)

from shelter_tapo.kasa_light import KasaLight, LightReading

# One call makes up to four requests; the strip's first one after a pause logs in again.
ACTION_TIMEOUT = 20.0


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
    colors: list[Color] = Field(default_factory=list[Color], description="The colour presets")
    effects: list[str] = Field(default_factory=list[str])
    features: LightFeatures


def light_state(reading: LightReading) -> LightState:
    return LightState(
        on=reading.on,
        brightness=reading.brightness,
        color=reading.color,
        color_temp=reading.color_temp,
        effect=reading.effect,
        brightness_range=reading.brightness_range,
        color_temp_range=reading.color_temp_range,
        colors=list(reading.colors),
        effects=list(reading.effects),
        features=LightFeatures(color=reading.has_color),
    )


class Light(Entity[LightState]):
    """A light this connection has seen. It reaches the light through its device once
    discovery finds it, and through a new one when the light moves to a new address."""

    def __init__(self, local_id: str, name: str) -> None:
        # Everyone at home may switch the lights; an owner can hide one from guests.
        super().__init__(local_id, name=name, guests=True)
        self._device: KasaLight | None = None
        # One request at a time per light, and none on a device being replaced.
        self._lock = asyncio.Lock()

    @property
    def device(self) -> KasaLight | None:
        return self._device

    @property
    def answering(self) -> bool:
        """Its device answered its last read."""
        return self._device is not None and self.status == "live"

    async def adopt(self, device: KasaLight) -> KasaLight | None:
        """Reach the light through `device` from now on, which has just been read. Returns
        the device it replaces."""
        async with self._lock:
            replaced, self._device = self._device, device
            self.state = light_state(device.reading())
        return replaced

    async def retire(self) -> KasaLight | None:
        """Let go of its device, after the call in flight on it. Returns that device."""
        async with self._lock:
            replaced, self._device = self._device, None
        return replaced

    async def refresh(self) -> None:
        """Read the light; it is offline while that fails."""
        try:
            async with self._lock:
                self.state = light_state(await self._reachable().read())
        except Exception:
            self.offline()
            raise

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
            self.state = light_state(await device.read())

    @action(
        "Turn a light on if it is off, or off if it is on.", guests=True, timeout=ACTION_TIMEOUT
    )
    async def toggle(self) -> None:
        async with self._lock:
            device = self._reachable()
            await device.toggle()
            self.state = light_state(await device.read())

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

    def _reachable(self) -> KasaLight:
        """Hold its lock: the device may be replaced until then."""
        if self._device is None:
            raise OperationFailed(f"{self.name} is offline")
        return self._device
