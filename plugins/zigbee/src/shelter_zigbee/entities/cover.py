from collections.abc import Mapping
from typing import Literal

from pydantic import Field, JsonValue
from shelter_core import Call, InvalidArguments, Percent, State, Value, action

from shelter_zigbee.entities.part import Part, percent, text
from shelter_zigbee.exposes import check_value

type CoverMotion = Literal["open", "closed", "stopped"]

OPEN = "OPEN"
CLOSE = "CLOSE"
STOP = "STOP"
STATES: dict[str, CoverMotion] = {OPEN: "open", CLOSE: "closed", STOP: "stopped"}


class CoverFeatures(Value):
    position: bool = Field(description="It goes to a position")
    tilt: bool = Field(description="Its slats tilt")


class CoverState(State):
    state: CoverMotion | None = Field(default=None, description="None until the cover says")
    position: Percent | None = Field(default=None, description="0 closed, 100 open")
    tilt: Percent | None = None
    features: CoverFeatures


class Cover(Part[CoverState]):
    def read(self, values: Mapping[str, JsonValue]) -> CoverState:
        said = text(self.value(values, "state"))
        return CoverState(
            state=STATES.get(said.upper()) if said is not None else None,
            position=percent(self.value(values, "position")),
            tilt=percent(self.value(values, "tilt")),
            features=CoverFeatures(
                position=self.spec.expose("position") is not None,
                tilt=self.spec.expose("tilt") is not None,
            ),
        )

    @action("Open a cover.", guests=True)
    async def open(self) -> None:
        await self._move(OPEN)

    @action("Close a cover.", guests=True)
    async def close(self) -> None:
        await self._move(CLOSE)

    @action("Stop a cover that is moving.", guests=True)
    async def stop(self) -> None:
        await self._move(STOP)

    @action(
        "Move a cover to a position (0 closed, 100 open), or tilt its slats. Only the given "
        "fields change.",
        guests=True,
    )
    async def set(self, position: Percent | None = None, tilt: Percent | None = None) -> None:
        payload: dict[str, JsonValue] = {}
        for name, value in (("position", position), ("tilt", tilt)):
            if value is not None:
                key, expose = self.needed(name)
                check_value(expose, value)
                payload[key] = value
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        await self.send(payload)

    def capture(self) -> Call | None:
        state = self.state
        args: dict[str, JsonValue] = {}
        if state.position is not None:
            args["position"] = state.position
        if state.tilt is not None:
            args["tilt"] = state.tilt
        if args:
            return Call(target=self.id, op="zigbee.cover.set", args=args)
        if state.state == "open":
            return Call(target=self.id, op="zigbee.cover.open", args={})
        if state.state == "closed":
            return Call(target=self.id, op="zigbee.cover.close", args={})
        return None

    async def _move(self, command: str) -> None:
        key, expose = self.needed("state")
        # A cover without STOP says so here.
        check_value(expose, command)
        await self.send({key: command})
