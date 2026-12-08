from collections.abc import Callable, Mapping

from pydantic import Field, JsonValue
from shelter_core import Event, Percent, State, Timestamp, Value

from shelter_zigbee.entities.part import Part, percent
from shelter_zigbee.exposes import Description
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec

ACTION = "action"


class Pressed(Event):
    action: str = Field(description="Zigbee2MQTT's name, such as single, double, hold or on_l1")
    endpoint: str | None = Field(description="The endpoint the action names, if it names one")


class LastPress(Value):
    action: str
    endpoint: str | None
    at: Timestamp


class RemoteState(State):
    battery: Percent | None = None
    actions: list[str] = Field(description="The actions it sends")
    last: LastPress | None = Field(
        default=None, description="Its last press since the connection started"
    )


class Remote(Part[RemoteState], events=[Pressed]):
    def __init__(
        self,
        spec: EntitySpec,
        description: Description,
        link: Link,
        clock: Callable[[], float],
    ) -> None:
        super().__init__(spec, description, link)
        self._clock = clock
        self._last: LastPress | None = None

    def read(self, values: Mapping[str, JsonValue]) -> RemoteState:
        actions = [
            str(value)
            for expose in self.spec.exposes
            if expose.name == ACTION
            for value in expose.values or []
        ]
        battery = percent(values.get("battery"))
        return RemoteState(battery=battery, actions=actions, last=self._last)

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        # A retained message replays the last press.
        if retained:
            return
        for expose in self.spec.exposes:
            if expose.name != ACTION or expose.property is None:
                continue
            action = message.get(expose.property)
            if isinstance(action, str) and action:
                endpoint = expose.endpoint or self._endpoint(action)
                self.emit(Pressed(action=action, endpoint=endpoint))
                self._last = LastPress(action=action, endpoint=endpoint, at=self._clock())
                if self.status == "live":
                    self.update(last=self._last)

    def _endpoint(self, action: str) -> str | None:
        """Zigbee2MQTT ends the action of a device's endpoint with its name: `single_left`."""
        for endpoint in self.description.endpoints.values():
            if endpoint.name is not None and action.endswith(f"_{endpoint.name}"):
                return endpoint.name
        return None
