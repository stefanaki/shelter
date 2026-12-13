import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from pydantic import JsonValue, TypeAdapter, ValidationError

from shelter_zigbee.bridge import read_event, read_state
from shelter_zigbee.entities.device_state import read_timestamp
from shelter_zigbee.exposes import COORDINATOR, Description, is_action, read_devices
from shelter_zigbee.mapping import EntitySpec, entity_specs
from shelter_zigbee.mqtt import Message
from shelter_zigbee.options import DeviceOptions, Options, read_options

AVAILABILITY = "/availability"
LAST_SEEN = "last_seen"
# Commands to a device, not its state.
IGNORED_SUFFIXES = ("/set", "/get")
INTERVIEW_STATES = {"started": "IN_PROGRESS", "successful": "SUCCESSFUL", "failed": "FAILED"}

_OBJECT = TypeAdapter(dict[str, JsonValue])


class DeviceEntity(Protocol):
    """What an entity made from a device does for `Devices`; the connection makes it."""

    description: Description

    @property
    def local_id(self) -> str: ...

    @property
    def endpoint(self) -> str | None:
        """The endpoint it is made from, by name; None for the whole device."""
        ...

    def show(self, values: Mapping[str, JsonValue], available: bool | None) -> None: ...

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        """One state message as the device sent it, its actions among it."""
        ...


type Make = Callable[[Description, list[EntitySpec]], list[DeviceEntity]]


@dataclass(slots=True)
class _Known:
    description: Description
    specs: list[EntitySpec]
    entities: list[DeviceEntity]


class Devices:
    def __init__(
        self,
        *,
        make: Make,
        remove: Callable[[str], None],
        now: Callable[[], float],
        log: logging.Logger,
    ) -> None:
        """`make` adds a device's entities and gives them; `remove` takes a local id."""
        self._make = make
        self._now = now
        self._remove = remove
        self._log = log
        self._known: dict[str, _Known] = {}
        # By friendly name, as the topics name them: a retained state may come before the
        # device's description.
        self._values: dict[str, dict[str, JsonValue]] = {}
        self._available: dict[str, bool] = {}
        self._options = Options()
        self._coordinator: str | None = None

    def description(self, ieee_address: str) -> Description | None:
        known = self._known.get(ieee_address)
        return known.description if known is not None else None

    def descriptions(self) -> list[Description]:
        return [known.description for known in self._known.values()]

    def entities(self, ieee_address: str) -> list[DeviceEntity]:
        known = self._known.get(ieee_address)
        return list(known.entities) if known is not None else []

    def entity(self, local_id: str) -> DeviceEntity | None:
        for known in self._known.values():
            for entity in known.entities:
                if entity.local_id == local_id:
                    return entity
        return None

    def options(self, ieee_address: str) -> DeviceOptions:
        return self._options.of(ieee_address)

    def coordinator(self) -> str | None:
        """The coordinator's IEEE address, once `bridge/devices` has named it."""
        return self._coordinator

    @property
    def restart_required(self) -> bool:
        """A changed option waits for Zigbee2MQTT to restart."""
        return self._options.restart_required

    def informed(self, payload: bytes) -> None:
        """A `bridge/info` message: the options of every device."""
        options = read_options(payload, self._log)
        if options is None:
            return
        self._options = options
        for known in self._known.values():
            self._show(known)

    def described(self, payload: bytes) -> None:
        """A `bridge/devices` message: every device there is, and the coordinator."""
        described = read_devices(payload, self._log)
        coordinators = [d.ieee_address for d in described if d.type == COORDINATOR]
        if coordinators:
            self._coordinator = coordinators[0]
        found = {d.ieee_address: d for d in described if d.type != COORDINATOR}
        for ieee_address in [i for i in self._known if i not in found]:
            self._drop(ieee_address)
        for description in found.values():
            self._describe(description)

    def event(self, payload: bytes) -> None:
        """A `bridge/event` message: a device joined, was interviewed, or left."""
        event = read_event(payload)
        if event is None:
            return
        data = event.data
        known = self._known.get(data.ieee_address)
        match event.type:
            case "device_joined" if known is None:
                self._log.info("%s joined (%s)", data.friendly_name, data.ieee_address)
                self._describe(
                    Description(ieee_address=data.ieee_address, friendly_name=data.friendly_name)
                )
            case "device_interview":
                state = INTERVIEW_STATES.get(data.status or "", "PENDING")
                description = known.description if known else None
                description = description or Description(
                    ieee_address=data.ieee_address, friendly_name=data.friendly_name
                )
                self._describe(description.model_copy(update={"interview_state": state}))
            case "device_leave" if known is not None:
                self._log.info("%s left (%s)", data.friendly_name, data.ieee_address)
                self._drop(data.ieee_address)
            case _:
                pass

    def message(self, message: Message) -> None:
        """A device's state (`<name>`) or availability (`<name>/availability`)."""
        topic = message.topic
        if topic.startswith("bridge/") or topic.endswith(IGNORED_SUFFIXES):
            return
        if topic.endswith(AVAILABILITY):
            name = topic.removesuffix(AVAILABILITY)
            self._available[name] = read_state(message.payload) == "online"
            for known in self._named(name):
                self._show(known)
            return
        try:
            values = _OBJECT.validate_json(message.payload)
        except ValidationError:
            return
        kept = {k: v for k, v in values.items() if not is_action(k)}
        now = self._now()
        if not message.retained and LAST_SEEN not in kept:
            # Zigbee2MQTT sends its own only when set to; a message that comes now was heard
            # now. A retained one is from before, so it says nothing.
            kept[LAST_SEEN] = now * 1000
        elif (seen := read_timestamp(kept.get(LAST_SEEN))) is not None and seen > now:
            # Its clock is ahead of the hub's (or a simulator's fixture is): no device was
            # heard in the future, and a scan's later time must still replace it.
            kept[LAST_SEEN] = now * 1000
        self._values[topic] = self._values.get(topic, {}) | kept
        for known in self._named(topic):
            self._show(known)
            for entity in known.entities:
                entity.received(values, retained=message.retained)

    def heard(self, ieee_address: str, when: float) -> None:
        """The coordinator heard the device at `when` (a network scan's): its last seen,
        unless it was heard later, by the connection or by Zigbee2MQTT's own time. A time
        ahead of the hub's clock is now."""
        known = self._known.get(ieee_address)
        if known is None:
            return
        when = min(when, self._now())
        values = self._values.setdefault(known.description.friendly_name, {})
        before = read_timestamp(values.get(LAST_SEEN))
        if before is None or before < when:
            values[LAST_SEEN] = when * 1000
            self._show(known)

    def _named(self, friendly_name: str) -> list[_Known]:
        return [k for k in self._known.values() if k.description.friendly_name == friendly_name]

    def _describe(self, description: Description) -> None:
        specs = entity_specs(description)
        known = self._known.get(description.ieee_address)
        if known is not None and (
            known.description.friendly_name != description.friendly_name or known.specs != specs
        ):
            # An entity's name is fixed: a renamed device comes back as new entities of the
            # same ids. So does one whose entities change, as after its first interview.
            self._drop(description.ieee_address)
            known = None
        if known is None:
            known = _Known(description, specs, self._make(description, specs))
            self._known[description.ieee_address] = known
        known.description = description
        for entity in known.entities:
            entity.description = description
        self._show(known)

    def _show(self, known: _Known) -> None:
        name = known.description.friendly_name
        for entity in known.entities:
            entity.show(self._values.get(name, {}), self._available.get(name))

    def _drop(self, ieee_address: str) -> None:
        known = self._known.pop(ieee_address)
        for entity in known.entities:
            self._remove(entity.local_id)
