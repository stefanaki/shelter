"""Tapo lights: the `tapo.light` entity type, and `KasaLight`, a light through python-kasa."""

import colorsys

from kasa import Device, Module
from kasa.interfaces import Light as LightModule
from kasa.interfaces import LightEffect, LightState
from pydantic import Field, JsonValue
from shelter_core import Color, EntityType, InvalidArguments, Percent, Ref, Step

LOCAL_ID = "light"
EFFECT_OFF = LightEffect.LIGHT_EFFECTS_OFF


class Light(EntityType, capabilities={"brightness", "color", "color_temp", "effects"}):
    on: bool
    brightness: Percent | None = None
    # Set in color mode; in white mode `color_temp` is set instead.
    color: Color | None = None
    color_temp: int | None = Field(default=None, description="Kelvin, in white mode")
    effect: str | None = Field(default=None, description="The running effect, if any")

    def describe(self) -> str:
        if not self.on:
            return "off"
        parts = ["on"]
        if self.brightness is not None:
            parts.append(f"brightness {self.brightness}")
        if self.effect:
            parts.append(f"effect {self.effect}")
        elif self.color:
            parts.append(f"color {self.color}")
        elif self.color_temp:
            parts.append(f"white {self.color_temp}K")
        return ", ".join(parts)

    def capture(self, entity: Ref["Light"]) -> Step | None:
        args: dict[str, JsonValue] = {"light": entity.id, "on": self.on}
        if self.on:
            if self.brightness is not None:
                args["brightness"] = self.brightness
            if self.effect:
                args["effect"] = self.effect
            elif self.color:
                args["color"] = self.color
            elif self.color_temp:
                args["color_temp"] = self.color_temp
        return Step(op=f"{entity.entity.plugin}.set_light", args=args)


class KasaLight:
    """A Tapo light through python-kasa (KLAP; needs Third-Party Compatibility on).

    Its state is the device's as of the last `update()`, which the connection makes."""

    def __init__(self, device: Device, light: LightModule) -> None:
        self._dev = device
        self._light = light

    @classmethod
    def of(cls, device: Device) -> "KasaLight | None":
        """The device as a light, if it is one. The device has been updated."""
        light = device.modules.get(Module.Light)
        return None if light is None else cls(device, light)

    @property
    def name(self) -> str:
        return self._dev.alias or self._dev.model

    @property
    def _effects(self) -> LightEffect | None:
        return self._dev.modules.get(Module.LightEffect)

    @property
    def capabilities(self) -> frozenset[str]:
        caps: set[str] = set()
        for cap, attr in (("brightness", "brightness"), ("color", "hsv")):
            if self._light.has_feature(attr):  # pyright: ignore[reportUnknownMemberType]
                caps.add(cap)
        if self.temp_range:
            caps.add("color_temp")
        if self.effects:
            caps.add("effects")
        return frozenset(caps)

    @property
    def effects(self) -> tuple[str, ...]:
        fx = self._effects
        return tuple(e for e in fx.effect_list if e != EFFECT_OFF) if fx else ()

    @property
    def temp_range(self) -> tuple[int, int] | None:
        ct = self._dev.modules.get(Module.ColorTemperature)
        return (ct.valid_temperature_range.min, ct.valid_temperature_range.max) if ct else None

    @property
    def ranges(self) -> dict[str, tuple[int, int]]:
        """The bounds the device reports for brightness and white."""
        ranges: dict[str, tuple[int, int]] = {}
        brightness = self._light.get_feature("brightness")  # pyright: ignore[reportUnknownMemberType]
        if brightness is not None:
            ranges["brightness"] = (brightness.minimum_value, brightness.maximum_value)
        if self.temp_range:
            ranges["color_temp"] = self.temp_range
        return ranges

    @property
    def colors(self) -> tuple[str, ...]:
        """The device's colour presets as #rrggbb; white and brightness presets are left out."""
        presets = self._dev.modules.get(Module.LightPreset)
        if presets is None or "color" not in self.capabilities:
            return ()
        found: dict[str, None] = {}
        for state in presets.preset_states_list:
            if state.hue is not None and state.saturation is not None and not state.color_temp:
                found[hs_to_hex(state.hue, state.saturation)] = None
        return tuple(found)

    @property
    def options(self) -> dict[str, tuple[str, ...]]:
        options = {"effects": self.effects, "colors": self.colors}
        return {key: values for key, values in options.items() if values}

    @property
    def _effect(self) -> str | None:
        fx = self._effects
        return fx.effect if fx and fx.effect != EFFECT_OFF else None

    def value(self) -> Light:
        """`color` in color mode, `color_temp` in white mode. The light reports a
        temperature of 0 in color mode."""
        caps, light = self.capabilities, self._light
        temp = light.color_temp if "color_temp" in caps else 0
        hsv = light.hsv if "color" in caps and not temp else None
        return Light(
            on=self._dev.is_on,
            brightness=light.brightness if "brightness" in caps else None,
            color=hs_to_hex(hsv.hue, hsv.saturation) if hsv else None,
            color_temp=temp or None,
            effect=self._effect,
        )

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
        caps = self.capabilities
        for value, cap in (
            (color, "color"),
            (color_temp, "color_temp"),
            (brightness, "brightness"),
        ):
            if value is not None and cap not in caps:
                raise InvalidArguments(f"{self.name} does not support {cap}")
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
                temp = 0 if "color_temp" in caps else None  # 0 is color mode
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
