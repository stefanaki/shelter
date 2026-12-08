from abc import abstractmethod
from collections.abc import Mapping

from pydantic import JsonValue
from shelter_core import Entity, InvalidArguments, State

from shelter_zigbee.exposes import Description, Expose
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec

ENDPOINT = (
    "The endpoint it is made from, as Zigbee2MQTT names it (`left`); none for a device's only one"
)


class Part[S: State](Entity[S], helper=True):
    def __init__(self, spec: EntitySpec, description: Description, link: Link) -> None:
        # Everyone at home may use them; an owner can hide one from guests.
        super().__init__(spec.local_id, name=spec.name, guests=True)
        self.spec = spec
        self.description = description
        self._link = link

    @property
    def endpoint(self) -> str | None:
        return self.spec.endpoint

    def show(self, values: Mapping[str, JsonValue], available: bool | None) -> None:
        """An unavailable device keeps its last state, offline: its status says it."""
        if available is False:
            self.offline()
        else:
            self.state = self.read(values)

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        """One state message as the device sent it, after `show`: for what only the message
        carries, such as an action or a reading of now. `show` has the changes of state."""

    @abstractmethod
    def read(self, values: Mapping[str, JsonValue]) -> S: ...

    def value(self, values: Mapping[str, JsonValue], name: str) -> JsonValue:
        expose = self.spec.expose(name)
        return values.get(expose.property or "") if expose is not None else None

    def needed(self, name: str) -> tuple[str, Expose]:
        """The property and the expose that a change needs; `InvalidArguments` when the
        device lacks it."""
        expose = self.spec.expose(name)
        if expose is None or expose.property is None:
            raise InvalidArguments(f"{self.name} has no {name.replace('_', ' ')}")
        return expose.property, expose

    async def send(self, values: Mapping[str, JsonValue]) -> None:
        await self._link.set(self.description.friendly_name, values)


def is_on(expose: Expose | None, value: JsonValue) -> bool | None:
    if expose is None:
        return None
    if value == expose.value_on:
        return True
    if value == expose.value_off:
        return False
    return None


def number(value: JsonValue) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def integer(value: JsonValue) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return round(value)


def percent(value: JsonValue) -> int | None:
    """None for a reading outside 0-100, which some devices send."""
    found = integer(value)
    return found if found is not None and 0 <= found <= 100 else None


def text(value: JsonValue) -> str | None:
    return value if isinstance(value, str) else None


def switched(expose: Expose, on: bool) -> JsonValue:
    value = expose.value_on if on else expose.value_off
    if value is None:
        return "ON" if on else "OFF"
    return value


def toggled(expose: Expose, on: bool | None, name: str) -> JsonValue:
    if expose.value_toggle is not None:
        return expose.value_toggle
    if on is None:
        raise InvalidArguments(f"{name} has not said whether it is on")
    return switched(expose, not on)


def choices(expose: Expose | None) -> list[str]:
    """An enum's values as text; none when the device lacks the expose."""
    if expose is None or expose.values is None:
        return []
    return [str(value) for value in expose.values]
