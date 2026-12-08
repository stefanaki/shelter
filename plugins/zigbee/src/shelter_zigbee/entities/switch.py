from collections.abc import Mapping

from pydantic import Field, JsonValue
from shelter_core import Call, State, action

from shelter_zigbee.entities.measured import Measured
from shelter_zigbee.entities.part import ENDPOINT, is_on, number, switched, toggled

STORED = ("power", "energy")


class SwitchState(State):
    on: bool | None = Field(default=None, description="None until the switch says")
    power: float | None = Field(default=None, description="Watts")
    energy: float | None = Field(default=None, description="kWh")
    voltage: float | None = Field(default=None, description="Volts")
    current: float | None = Field(default=None, description="Amperes")
    measured: list[str] = Field(description="The fields `history` takes")
    endpoint: str | None = Field(default=None, description=ENDPOINT)


class Switch(Measured[SwitchState]):
    def read(self, values: Mapping[str, JsonValue]) -> SwitchState:
        return SwitchState(
            on=is_on(self.spec.expose("state"), self.value(values, "state")),
            power=number(self.value(values, "power")),
            energy=number(self.value(values, "energy")),
            voltage=number(self.value(values, "voltage")),
            current=number(self.value(values, "current")),
            measured=self.measured(),
            endpoint=self.endpoint,
        )

    def measured(self) -> list[str]:
        return [name for name in STORED if self.spec.expose(name) is not None]

    @action("Switch it on or off.", guests=True)
    async def set(self, on: bool) -> None:
        key, expose = self.needed("state")
        await self.send({key: switched(expose, on)})

    @action("Switch it on if it is off, or off if it is on.", guests=True)
    async def toggle(self) -> None:
        key, expose = self.needed("state")
        on = self.state.on if self.status == "live" else None
        await self.send({key: toggled(expose, on, self.name)})

    def capture(self) -> Call | None:
        if self.state.on is None:
            return None
        return Call(target=self.id, op="zigbee.switch.set", args={"on": self.state.on})
