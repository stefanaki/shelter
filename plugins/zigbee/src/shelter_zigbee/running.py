import logging
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial

from shelter_core import Entity, State, Store

from shelter_zigbee.devices import DeviceEntity, Devices
from shelter_zigbee.entities.group import Group, group_members
from shelter_zigbee.entities.typed import device_entities
from shelter_zigbee.exposes import Description
from shelter_zigbee.groups import GroupDescription, GroupEntity, Groups
from shelter_zigbee.history import Readings
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec
from shelter_zigbee.mqtt import Broker, Message
from shelter_zigbee.operations import (
    BindingOperations,
    GroupOperations,
    NetworkOperations,
    PairingOperations,
)
from shelter_zigbee.pairing import Joins
from shelter_zigbee.programs import USER
from shelter_zigbee.status import Zigbee2mqtt
from shelter_zigbee.targets import Targets
from shelter_zigbee.timers import SleepUntil, Timers


@dataclass(frozen=True, slots=True)
class Entities:
    """Where the network's entities go: the connection's own `add` and `remove`."""

    add: Callable[[Entity[State]], object]
    remove: Callable[[str], None]


class RunningNetwork:
    def __init__(
        self,
        *,
        connection: str,
        broker: Broker,
        password: str,
        entities: Entities,
        zigbee2mqtt: Zigbee2mqtt,
        store: Store,
        now: Callable[[], float],
        sleep_until: SleepUntil,
        log: logging.Logger,
    ) -> None:
        """`connection`: the connection's id. `zigbee2mqtt` outlives a run: the health
        reads it."""
        self._entities = entities
        self._zigbee2mqtt = zigbee2mqtt
        self._now = now
        self.link = Link(
            broker,
            client_id=f"shelter-{connection}",
            username=USER,
            password=password,
            handler=self._on_message,
            log=log,
        )
        self.timers = Timers(sleep_until)
        self.readings = Readings(store, now, log)
        self.devices = Devices(make=self._make_entities, remove=self._removed, now=now, log=log)
        self.groups = Groups(make=self._make_group, remove=entities.remove, log=log)
        self.joins = Joins(now)
        self._targets = Targets(connection, self.devices, self.groups)
        bridge = self.link.bridge
        self.pairing = PairingOperations(bridge, self._targets, self.joins)
        self.grouping = GroupOperations(bridge, self._targets)
        self.bindings = BindingOperations(bridge, self._targets)
        self.network_admin = NetworkOperations(bridge, self._targets, now, self.devices.heard)

    def _make_entities(
        self, description: Description, specs: list[EntitySpec]
    ) -> list[DeviceEntity]:
        made = device_entities(
            description,
            specs,
            self.link,
            self.readings,
            self._now,
            self.timers,
            self.devices.options,
            self.devices.coordinator,
            self._targets.names_taken,
        )
        for entity in made:
            self._entities.add(entity)
        # A new list: a list is invariant in its items.
        return [*made]

    def _removed(self, local_id: str) -> None:
        self.timers.cancel(local_id)
        self._entities.remove(local_id)

    def _make_group(self, description: GroupDescription) -> GroupEntity:
        group = Group(description, self.link, partial(group_members, self.devices))
        self._entities.add(group)
        return group

    def _on_message(self, message: Message) -> None:
        payload = message.payload
        match message.topic:
            case "bridge/state":
                self._zigbee2mqtt.stated(payload)
            case "bridge/logging":
                self._zigbee2mqtt.logged(payload)
                self.joins.logged(payload)
            case "bridge/info":
                self.devices.informed(payload)
                self.joins.informed(payload)
                self._zigbee2mqtt.informed()
            case "bridge/devices":
                self.devices.described(payload)
                self.groups.refresh()
            case "bridge/groups":
                self.groups.described(payload)
            case "bridge/event":
                self.joins.event(payload)
                self.devices.event(payload)
                self.groups.refresh()
            case _:
                self.devices.message(message)
                self.groups.refresh()
