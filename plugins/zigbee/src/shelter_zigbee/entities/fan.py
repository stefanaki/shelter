from collections.abc import Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import Call, InvalidArguments, OneOf, Range, State, Within, action

from shelter_zigbee.entities.part import Part, choices, integer, is_on, switched, text


class FanState(State):
    on: bool | None = Field(default=None, description="None until the fan says")
    mode: str | None = Field(default=None, description="Such as low, medium, high or auto")
    speed: int | None = None
    modes: list[str] = Field(default_factory=list[str])
    speed_range: Range | None = None


class Fan(Part[FanState]):
    def read(self, values: Mapping[str, JsonValue]) -> FanState:
        speed = self.spec.expose("speed")
        speed_range = None
        if speed is not None and speed.value_min is not None and speed.value_max is not None:
            speed_range = Range(min=round(speed.value_min), max=round(speed.value_max))
        return FanState(
            on=is_on(self.spec.expose("state"), self.value(values, "state")),
            mode=text(self.value(values, "mode")),
            speed=integer(self.value(values, "speed")),
            modes=choices(self.spec.expose("mode")),
            speed_range=speed_range,
        )

    @action(
        "Change a fan. Only the given fields change: on/off, a mode, or a speed within its range.",
        guests=True,
    )
    async def set(
        self,
        on: bool | None = None,
        mode: Annotated[str, OneOf("modes")] | None = None,
        speed: Annotated[int, Within("speed_range")] | None = None,
    ) -> None:
        payload: dict[str, JsonValue] = {}
        if on is not None:
            key, expose = self.needed("state")
            payload[key] = switched(expose, on)
        if mode is not None:
            payload[self.needed("mode")[0]] = mode
        if speed is not None:
            payload[self.needed("speed")[0]] = speed
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        await self.send(payload)

    def capture(self) -> Call | None:
        state = self.state
        if state.on is None:
            return None
        args: dict[str, JsonValue] = {"on": state.on}
        if state.on and state.mode is not None:
            args["mode"] = state.mode
        elif state.on and state.speed is not None:
            args["speed"] = state.speed
        return Call(target=self.id, op="zigbee.fan.set", args=args)
