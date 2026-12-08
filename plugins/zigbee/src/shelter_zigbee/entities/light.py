from collections.abc import Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import (
    Call,
    Color,
    InvalidArguments,
    OneOf,
    Percent,
    Range,
    State,
    Value,
    Within,
    action,
)

from shelter_zigbee.entities.part import (
    ENDPOINT,
    Part,
    choices,
    is_on,
    number,
    switched,
    text,
    toggled,
)
from shelter_zigbee.exposes import Expose
from shelter_zigbee.units import (
    LEVEL_MAX,
    hex_of_hs,
    hex_of_xy,
    kelvin_of,
    level_of,
    mireds_of,
    percent_of,
)

MAX_TRANSITION = 300
# Bounds for a light whose range Zigbee2MQTT does not give: that of white light bulbs.
MIN_KELVIN = 1000
MAX_KELVIN = 10000
WHITE_MODE = "color_temp"
HS_MODE = "hs"


class LightFeatures(Value):
    brightness: bool = Field(description="It dims")
    color: bool = Field(description="It takes a colour, besides white")


class LightState(State):
    on: bool | None = Field(default=None, description="None until the light says")
    brightness: Percent | None = None
    # In colour mode; in white mode `color_temp` is set instead. A light that does not say
    # its mode may show both.
    color: Color | None = None
    color_temp: int | None = Field(default=None, description="Kelvin, in white mode")
    effect: str | None = Field(default=None, description="The running effect, if the light says")
    power_on_behavior: str | None = Field(
        default=None, description="What it does when power comes back"
    )
    color_temp_range: Range | None = Field(default=None, description="Kelvin")
    effects: list[str] = Field(default_factory=list[str])
    power_on_behaviors: list[str] = Field(default_factory=list[str])
    features: LightFeatures
    endpoint: str | None = Field(default=None, description=ENDPOINT)


class Light(Part[LightState]):
    def read(self, values: Mapping[str, JsonValue]) -> LightState:
        mode = text(values.get(self._key("color_mode")))
        white = self.spec.expose("color_temp")
        mireds = number(self.value(values, "color_temp"))
        return LightState(
            on=is_on(self.spec.expose("state"), self.value(values, "state")),
            brightness=self._brightness(values),
            color=None if mode == WHITE_MODE else _color(self._color_value(values), mode),
            color_temp=kelvin_of(mireds) if mireds and mode in (None, WHITE_MODE) else None,
            effect=text(self.value(values, "effect")),
            power_on_behavior=text(self.value(values, "power_on_behavior")),
            color_temp_range=_kelvin_range(white) if white is not None else None,
            effects=choices(self.spec.expose("effect")),
            power_on_behaviors=choices(self.spec.expose("power_on_behavior")),
            features=LightFeatures(
                brightness=self.spec.expose("brightness") is not None,
                color=self._color_expose() is not None,
            ),
            endpoint=self.endpoint,
        )

    @action(
        "Change a light. Only the given fields change: on/off, brightness (0-100), color "
        "(#rrggbb), color temperature in kelvin, an effect, or what it does when power comes "
        "back. `transition`: seconds to fade.",
        guests=True,
    )
    async def set(
        self,
        on: bool | None = None,
        brightness: Percent | None = None,
        color: Color | None = None,
        color_temp: Annotated[
            int,
            Within("color_temp_range"),
            Field(ge=MIN_KELVIN, le=MAX_KELVIN, description="Color temperature in kelvin"),
        ]
        | None = None,
        effect: Annotated[str, OneOf("effects")] | None = None,
        power_on_behavior: Annotated[str, OneOf("power_on_behaviors")] | None = None,
        transition: Annotated[float, Field(ge=0, le=MAX_TRANSITION, description="Seconds")]
        | None = None,
    ) -> None:
        payload: dict[str, JsonValue] = {}
        if on is not None:
            key, expose = self.needed("state")
            payload[key] = switched(expose, on)
        if brightness is not None:
            key, expose = self.needed("brightness")
            payload[key] = level_of(brightness, expose.value_max or LEVEL_MAX)
        if color is not None:
            expose = self._color_expose()
            if expose is None or expose.property is None:
                raise InvalidArguments(f"{self.name} takes no colour")
            payload[expose.property] = {"hex": color}
        if color_temp is not None:
            key, expose = self.needed("color_temp")
            payload[key] = _mireds_within(expose, color_temp)
        if effect is not None:
            payload[self.needed("effect")[0]] = effect
        if power_on_behavior is not None:
            payload[self.needed("power_on_behavior")[0]] = power_on_behavior
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        if transition is not None:
            payload["transition"] = transition
        await self.send(payload)

    @action("Turn a light on if it is off, or off if it is on.", guests=True)
    async def toggle(self) -> None:
        key, expose = self.needed("state")
        on = self.state.on if self.status == "live" else None
        await self.send({key: toggled(expose, on, self.name)})

    def capture(self) -> Call | None:
        state = self.state
        if state.on is None:
            return None
        args: dict[str, JsonValue] = {"on": state.on}
        if state.on:
            if state.brightness is not None:
                args["brightness"] = state.brightness
            if state.color is not None:
                args["color"] = state.color
            elif state.color_temp is not None:
                args["color_temp"] = state.color_temp
        return Call(target=self.id, op="zigbee.light.set", args=args)

    def _key(self, name: str) -> str:
        """A state key that no expose names, with the light's endpoint."""
        return f"{name}_{self.spec.endpoint}" if self.spec.endpoint else name

    def _brightness(self, values: Mapping[str, JsonValue]) -> int | None:
        expose = self.spec.expose("brightness")
        level = number(self.value(values, "brightness"))
        if expose is None or level is None:
            return None
        return percent_of(level, expose.value_max or LEVEL_MAX)

    def _color_expose(self) -> Expose | None:
        return self.spec.expose("color_xy") or self.spec.expose("color_hs")

    def _color_value(self, values: Mapping[str, JsonValue]) -> JsonValue:
        expose = self._color_expose()
        return values.get(expose.property or "") if expose is not None else None


def _color(value: JsonValue, mode: str | None) -> str | None:
    """Zigbee2MQTT sends x and y, and hue and saturation in hs mode."""
    if not isinstance(value, dict):
        return None
    hue, saturation = number(value.get("hue")), number(value.get("saturation"))
    if mode == HS_MODE and hue is not None and saturation is not None:
        return hex_of_hs(hue, saturation)
    x, y = number(value.get("x")), number(value.get("y"))
    if x is not None and y is not None:
        return hex_of_xy(x, y)
    if hue is not None and saturation is not None:
        return hex_of_hs(hue, saturation)
    return None


def _kelvin_range(expose: Expose) -> Range | None:
    if not expose.value_min or not expose.value_max:
        return None
    return Range(min=kelvin_of(expose.value_max), max=kelvin_of(expose.value_min))


def _mireds_within(expose: Expose, kelvin: int) -> int:
    mireds = mireds_of(kelvin)
    if expose.value_min is not None:
        mireds = max(mireds, round(expose.value_min))
    if expose.value_max is not None:
        mireds = min(mireds, round(expose.value_max))
    return mireds
