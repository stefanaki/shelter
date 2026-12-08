from collections.abc import Callable, Collection

from shelter_zigbee.entities.climate import Climate
from shelter_zigbee.entities.cover import Cover
from shelter_zigbee.entities.device import Device
from shelter_zigbee.entities.fan import Fan
from shelter_zigbee.entities.light import Light
from shelter_zigbee.entities.lock import Lock
from shelter_zigbee.entities.remote import Remote
from shelter_zigbee.entities.sensor import Sensor
from shelter_zigbee.entities.siren import Siren
from shelter_zigbee.entities.switch import Switch
from shelter_zigbee.entities.valve import Valve
from shelter_zigbee.exposes import Description
from shelter_zigbee.history import Readings
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec
from shelter_zigbee.options import DeviceOptions
from shelter_zigbee.timers import Timers

type TypedEntity = Light | Switch | Cover | Lock | Climate | Fan | Valve | Siren | Sensor | Remote


def typed_entity(
    spec: EntitySpec,
    description: Description,
    link: Link,
    readings: Readings,
    clock: Callable[[], float],
    timers: Timers,
) -> TypedEntity:
    match spec.kind:
        case "light":
            return Light(spec, description, link)
        case "switch":
            return Switch(spec, description, link, readings)
        case "cover":
            return Cover(spec, description, link)
        case "lock":
            return Lock(spec, description, link, clock)
        case "climate":
            return Climate(spec, description, link, readings)
        case "fan":
            return Fan(spec, description, link)
        case "valve":
            return Valve(spec, description, link)
        case "siren":
            return Siren(spec, description, link, clock, timers)
        case "sensor":
            return Sensor(spec, description, link, readings)
        case "remote":
            return Remote(spec, description, link, clock)


def device_entities(
    description: Description,
    specs: list[EntitySpec],
    link: Link,
    readings: Readings,
    clock: Callable[[], float],
    timers: Timers,
    options: Callable[[str], DeviceOptions],
    coordinator: Callable[[], str | None],
    names_taken: Callable[[], Collection[str]],
) -> list[Device | TypedEntity]:
    """The device's entity first, then its typed ones; the device's shows the properties
    the typed ones do not."""
    parts = [typed_entity(spec, description, link, readings, clock, timers) for spec in specs]
    taken = frozenset(p for part in parts for p in part.spec.properties)
    return [Device(description, link, taken, options, coordinator, names_taken), *parts]
