from collections.abc import Mapping

from pydantic import Field, JsonValue
from shelter_core import Call, InvalidArguments, Percent, State, Value, action

from shelter_zigbee.entities.part import Part, is_on, percent, switched
from shelter_zigbee.exposes import check_value


class ValveFeatures(Value):
    position: bool = Field(description="It opens part way, to a position")
    dry: bool = Field(description="It says when no water reaches it")


class ValveState(State):
    open: bool | None = Field(default=None, description="None until the valve says")
    position: Percent | None = Field(default=None, description="How far it is open")
    dry: bool | None = Field(default=None, description="No water reaches it")
    features: ValveFeatures


class Valve(Part[ValveState]):
    def read(self, values: Mapping[str, JsonValue]) -> ValveState:
        dry = self.value(values, "dry")
        # `valve_state` is what the valve reports; `state` is what it was told.
        reported = is_on(self.spec.expose("valve_state"), self.value(values, "valve_state"))
        told = is_on(self.spec.expose("state"), self.value(values, "state"))
        return ValveState(
            open=reported if reported is not None else told,
            position=percent(self.value(values, "position")),
            dry=dry if isinstance(dry, bool) else None,
            features=ValveFeatures(
                position=self.spec.expose("position") is not None,
                dry=self.spec.expose("dry") is not None,
            ),
        )

    @action(
        "Open or close a valve, or open it to a position (0-100). Only the given fields change.",
        guests=True,
    )
    async def set(self, open: bool | None = None, position: Percent | None = None) -> None:
        payload: dict[str, JsonValue] = {}
        if open is not None:
            key, expose = self.needed("state")
            payload[key] = switched(expose, open)
        if position is not None:
            key, expose = self.needed("position")
            check_value(expose, position)
            payload[key] = position
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        await self.send(payload)

    def capture(self) -> Call | None:
        if self.state.open is None:
            return None
        return Call(target=self.id, op="zigbee.valve.set", args={"open": self.state.open})
