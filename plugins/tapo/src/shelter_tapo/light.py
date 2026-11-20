"""The tapo plugin's entity type, `tapo.light`, and its value from a light's reading."""

import colorsys
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import Color, EntityType, Percent, Ref, Step

from shelter_tapo.device import Reading

Kelvin = Annotated[int, Field(ge=1500, le=9000, description="Color temperature in kelvin")]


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


def light_value(r: Reading, capabilities: frozenset[str]) -> Light:
    """A light shows `color` in color mode and `color_temp` in white mode."""
    in_color = r.hue is not None and r.saturation is not None and not r.color_temp
    return Light(
        on=r.on,
        brightness=r.brightness if "brightness" in capabilities else None,
        color=hs_to_hex(r.hue or 0, r.saturation or 0)
        if "color" in capabilities and in_color
        else None,
        color_temp=(r.color_temp or None) if "color_temp" in capabilities else None,
        effect=r.effect if "effects" in capabilities else None,
    )


def hex_to_hs(color: str) -> tuple[int, int]:
    """#rrggbb -> (hue 0-360, saturation 0-100). Lightness is dropped: brightness is apart."""
    r, g, b = (int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    h, s, _ = colorsys.rgb_to_hsv(r, g, b)
    return round(h * 360) % 360, round(s * 100)


def hs_to_hex(hue: int, saturation: int) -> str:
    r, g, b = colorsys.hsv_to_rgb(hue / 360, saturation / 100, 1.0)
    return "#{:02x}{:02x}{:02x}".format(*(round(x * 255) for x in (r, g, b)))
