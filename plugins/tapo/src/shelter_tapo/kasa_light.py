"""A Tapo light through python-kasa (KLAP; needs Third-Party Compatibility on)."""

import asyncio
import colorsys
from dataclasses import dataclass

from kasa import Device, Module
from kasa.interfaces import Light as LightModule
from kasa.interfaces import LightEffect, LightState
from shelter_core import InvalidArguments, Range

from shelter_tapo.lan import DEVICE_TIMEOUT, device_name

EFFECT_OFF = LightEffect.LIGHT_EFFECTS_OFF


@dataclass(frozen=True, slots=True)
class LightReading:
    """A light as of its last read: what it does, and what it can do."""

    on: bool
    brightness: int | None
    # Set in color mode; in white mode `color_temp` is set instead.
    color: str | None
    color_temp: int | None
    effect: str | None
    has_color: bool
    brightness_range: Range | None
    color_temp_range: Range | None
    # The colour presets as #rrggbb; white and brightness presets are left out.
    colors: tuple[str, ...]
    effects: tuple[str, ...]


class KasaLight:
    """A light's device as python-kasa reaches it. What it reads is the device's as of the
    last `update()`."""

    def __init__(self, device: Device, light: LightModule) -> None:
        self._dev = device
        self._light = light

    @classmethod
    def of(cls, device: Device) -> "KasaLight | None":
        """The device as a light, if it is one. The device has been updated."""
        light = device.modules.get(Module.Light)
        return None if light is None else cls(device, light)

    @property
    def device(self) -> Device:
        return self._dev

    @property
    def name(self) -> str:
        return device_name(self._dev)

    async def read(self) -> LightReading:
        async with asyncio.timeout(DEVICE_TIMEOUT):
            await self._dev.update()
        return self.reading()

    def reading(self) -> LightReading:
        """The light as of the last update. The light reports a temperature of 0 in color
        mode."""
        light = self._light
        temp_range = self._temp_range
        temp = light.color_temp if temp_range else 0
        hsv = light.hsv if self._has_color and not temp else None
        return LightReading(
            on=self._dev.is_on,
            brightness=light.brightness if self._dimmable else None,
            color=hs_to_hex(hsv.hue, hsv.saturation) if hsv else None,
            color_temp=temp or None,
            effect=self._effect,
            has_color=self._has_color,
            brightness_range=self._brightness_range if self._dimmable else None,
            color_temp_range=temp_range,
            colors=self._colors,
            effects=self._effects_offered,
        )

    @property
    def _dimmable(self) -> bool:
        return self._light.has_feature("brightness")  # pyright: ignore[reportUnknownMemberType]

    @property
    def _has_color(self) -> bool:
        return self._light.has_feature("hsv")  # pyright: ignore[reportUnknownMemberType]

    @property
    def _effects(self) -> LightEffect | None:
        return self._dev.modules.get(Module.LightEffect)

    @property
    def _effects_offered(self) -> tuple[str, ...]:
        fx = self._effects
        return tuple(e for e in fx.effect_list if e != EFFECT_OFF) if fx else ()

    @property
    def _effect(self) -> str | None:
        fx = self._effects
        return fx.effect if fx and fx.effect != EFFECT_OFF else None

    @property
    def _temp_range(self) -> Range | None:
        ct = self._dev.modules.get(Module.ColorTemperature)
        if ct is None:
            return None
        bounds = ct.valid_temperature_range
        return Range(min=bounds.min, max=bounds.max)

    @property
    def _brightness_range(self) -> Range | None:
        brightness = self._light.get_feature("brightness")  # pyright: ignore[reportUnknownMemberType]
        if brightness is None:
            return None
        return Range(min=brightness.minimum_value, max=brightness.maximum_value)

    @property
    def _colors(self) -> tuple[str, ...]:
        presets = self._dev.modules.get(Module.LightPreset)
        if presets is None or not self._has_color:
            return ()
        found: dict[str, None] = {}
        for state in presets.preset_states_list:
            if state.hue is not None and state.saturation is not None and not state.color_temp:
                found[hs_to_hex(state.hue, state.saturation)] = None
        return tuple(found)

    async def change(
        self,
        *,
        on: bool | None,
        color: str | None,
        brightness: int | None,
        color_temp: int | None,
        effect: str | None,
    ) -> None:
        """Only the given fields change. Brightness 0 turns the light off."""
        supported = {
            "color": self._has_color,
            "color_temp": self._temp_range is not None,
            "brightness": self._dimmable,
        }
        given = {"color": color, "color_temp": color_temp, "brightness": brightness}
        for feature, value in given.items():
            if value is not None and not supported[feature]:
                raise InvalidArguments(f"{self.name} does not support {feature}")
        if brightness == 0:
            on, brightness = False, None

        if on is False:
            await self._set_state(on=False)
        elif effect is not None:
            await self._set_effect(effect, brightness)
            if not self._dev.is_on:
                await self._set_state(on=True)
        else:
            hue = saturation = temp = None
            if color is not None:
                hue, saturation = hex_to_hs(color)
                temp = 0 if supported["color_temp"] else None  # 0 is color mode
            if color_temp is not None:
                temp = color_temp
            if (color or color_temp) and self._effect:
                await self._set_effect(None)
            if any(v is not None for v in (on, brightness, hue, temp)):
                await self._set_state(
                    on=on, brightness=brightness, hue=hue, saturation=saturation, color_temp=temp
                )

    async def toggle(self) -> None:
        await self._set_state(on=not self._dev.is_on)

    async def _set_state(
        self,
        *,
        on: bool | None = None,
        brightness: int | None = None,
        hue: int | None = None,
        saturation: int | None = None,
        color_temp: int | None = None,
    ) -> None:
        """One request. Any light field without `on` turns the light on."""
        if on is False:
            await self._dev.turn_off()  # pyright: ignore[reportUnknownMemberType]
            return
        state = LightState(
            light_on=on,
            brightness=brightness,
            hue=hue,
            saturation=saturation,
            color_temp=color_temp,
        )
        await self._light.set_state(state)  # pyright: ignore[reportUnknownMemberType]

    async def _set_effect(self, effect: str | None, brightness: int | None = None) -> None:
        fx = self._effects
        if fx is None:
            raise InvalidArguments(f"{self.name} has no effects")
        await fx.set_effect(effect or EFFECT_OFF, brightness=brightness)  # pyright: ignore[reportUnknownMemberType]


def hex_to_hs(color: str) -> tuple[int, int]:
    """#rrggbb -> (hue 0-360, saturation 0-100). Lightness is dropped: brightness is apart."""
    r, g, b = (int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    h, s, _ = colorsys.rgb_to_hsv(r, g, b)
    return round(h * 360) % 360, round(s * 100)


def hs_to_hex(hue: int, saturation: int) -> str:
    r, g, b = colorsys.hsv_to_rgb(hue / 360, saturation / 100, 1.0)
    return "#{:02x}{:02x}{:02x}".format(*(round(x * 255) for x in (r, g, b)))
