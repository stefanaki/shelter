import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from typing import Literal

from pydantic import JsonValue
from shelter_core import InvalidArguments

from shelter_zigbee.devices import Devices
from shelter_zigbee.entities.group import Group
from shelter_zigbee.entities.light import Light
from shelter_zigbee.entities.switch import Switch
from shelter_zigbee.groups import Groups, group_local_id

ROUTER = "Router"


@dataclass(frozen=True, slots=True)
class Side:
    """One side of a binding: an entity id, and an endpoint of its device by number."""

    entity: str
    endpoint: int | None = None


@dataclass(frozen=True, slots=True)
class Address:
    """A binding's target by its IEEE address and endpoint, as the source's bindings name it:
    also one the network no longer lists as an entity."""

    ieee_address: str
    endpoint: int


@dataclass(frozen=True, slots=True)
class GroupId:
    """A binding's target group by its ID, as the source's bindings name it."""

    group_id: int


type Target = Side | Address | GroupId


def unbind_target(
    to: str | None, to_endpoint: int | None, to_address: str | None, to_group_id: int | None
) -> Target:
    """The one target `unbind` names: an entity, an address with its endpoint, or a group ID."""
    named = [each for each in (to, to_address, to_group_id) if each is not None]
    if len(named) > 1:
        raise InvalidArguments("unbind names more than one target: to, to_address or to_group_id")
    if to is not None:
        return Side(to, to_endpoint)
    if to_address is not None:
        if to_endpoint is None:
            raise InvalidArguments(f"{to_address}: to_address needs to_endpoint")
        return Address(to_address, to_endpoint)
    if to_group_id is not None:
        if to_endpoint is not None:
            raise InvalidArguments(f"Group {to_group_id}: a group has no endpoints")
        return GroupId(to_group_id)
    raise InvalidArguments("unbind names no target: to, to_address or to_group_id")


class Targets:
    def __init__(self, connection: str, devices: Devices, groups: Groups) -> None:
        """`connection`: the connection's id, which its entity ids start with."""
        self._connection = connection
        self._devices = devices
        self._groups = groups

    def router(self, entity_id: str) -> str:
        """The IEEE address of a router, from its zigbee.device entity id."""
        ieee_address = self._local_id(entity_id)
        device = self._devices.description(ieee_address)
        if device is None or device.type != ROUTER:
            raise InvalidArguments(f"{entity_id} is not a router of this network")
        return ieee_address

    def device_entity(self, ieee_address: str) -> str | None:
        known = self._devices.description(ieee_address) is not None
        return f"{self._connection}.{ieee_address}" if known else None

    def group_entity(self, group_id: int) -> str:
        return f"{self._connection}.{group_local_id(group_id)}"

    def group(self, entity_id: str) -> Group:
        found = self._groups.get(self._local_id(entity_id))
        if not isinstance(found, Group):
            raise InvalidArguments(f"{entity_id} is not a group of this network")
        return found

    def names_taken(self) -> frozenset[str]:
        """What Zigbee2MQTT finds a device or a group by, and the coordinator's address: a new
        name may not be one of them. `check_name` adds the coordinator's name."""
        devices = self._devices.descriptions()
        groups = self._groups.descriptions()
        coordinator = self._devices.coordinator()
        return frozenset(
            [
                *([] if coordinator is None else [coordinator]),
                *(d.friendly_name for d in devices),
                *(d.ieee_address for d in devices),
                *(g.friendly_name for g in groups),
                *(str(g.id) for g in groups),
            ]
        )

    def group_ids_taken(self) -> frozenset[int]:
        return frozenset(g.id for g in self._groups.descriptions())

    def membership(self, group: str, member: str) -> dict[str, JsonValue]:
        """A member is one endpoint of a device: Zigbee2MQTT takes the endpoint's name."""
        found = self.group(group)
        entity = self._devices.entity(self._local_id(member))
        if not isinstance(entity, Light | Switch):
            raise InvalidArguments(f"{member} is not a light or a switch of this network")
        payload: dict[str, JsonValue] = {
            "group": found.description.friendly_name,
            "device": entity.description.ieee_address,
        }
        if entity.endpoint is not None:
            payload["endpoint"] = entity.endpoint
        return payload

    def binding(
        self,
        source: Side,
        to: Target,
        clusters: Sequence[str] | None,
    ) -> dict[str, JsonValue]:
        """`source` is an entity of a device; `to` is one too, or a group, or a target by
        its address or group ID, which Zigbee2MQTT finds or refuses. An entity made from one
        endpoint names it; else a side's endpoint number does, or Zigbee2MQTT takes the
        device's default."""
        source_address, source_endpoint = self._endpoint(source)
        payload: dict[str, JsonValue] = {"from": source_address}
        if source_endpoint is not None:
            payload["from_endpoint"] = source_endpoint
        payload.update(self._target(to))
        if clusters is not None:
            payload["clusters"] = list(clusters)
        return payload

    def _target(self, to: Target) -> dict[str, JsonValue]:
        match to:
            case Address():
                return {"to": to.ieee_address, "to_endpoint": to.endpoint}
            case GroupId():
                return {"to": to.group_id}
            case Side():
                return self._entity_target(to)

    def _entity_target(self, to: Side) -> dict[str, JsonValue]:
        group = self._groups.get(self._local_id(to.entity))
        if isinstance(group, Group):
            if to.endpoint is not None:
                raise InvalidArguments(f"{to.entity}: a group has no endpoints")
            return {"to": group.description.friendly_name}
        target_address, target_endpoint = self._endpoint(to)
        if target_endpoint is None:
            return {"to": target_address}
        return {"to": target_address, "to_endpoint": target_endpoint}

    def _endpoint(self, side: Side) -> tuple[str, str | int | None]:
        """The side's device, and its endpoint by name or number."""
        entity = self._devices.entity(self._local_id(side.entity))
        if entity is None:
            raise InvalidArguments(f"{side.entity} is not a device of this network")
        description = entity.description
        if side.endpoint is None:
            return description.ieee_address, entity.endpoint
        endpoint = description.endpoints.get(str(side.endpoint))
        if endpoint is None:
            raise InvalidArguments(f"{side.entity} has no endpoint {side.endpoint}")
        if entity.endpoint is not None and endpoint.name != entity.endpoint:
            raise InvalidArguments(f"{side.entity} is endpoint {entity.endpoint}")
        return description.ieee_address, side.endpoint

    def _local_id(self, entity_id: str) -> str:
        """An id of another connection matches nothing here."""
        connection, _, local_id = entity_id.partition(".")
        return local_id if connection == self._connection else ""


# Zigbee2MQTT reads a topic ending with /<digits> as an endpoint, and matches "coordinator" first.
_ENDS_WITH_NUMBER = re.compile(r"/[0-9]*$")
_DELETE = 0x7F
_COORDINATOR = "coordinator"


def check_name(kind: Literal["device", "group"], name: str, taken: Collection[str]) -> None:
    problem: str | None = None
    if name.startswith("/") or name.endswith("/"):
        problem = "may not start or end with /"
    elif any(ord(c) < 0x20 or ord(c) == _DELETE for c in name):
        problem = "may not hold a control character"
    elif _ENDS_WITH_NUMBER.search(name):
        problem = "may not end with / and a number"
    elif "+" in name or "#" in name:
        problem = "may not hold + or #"
    elif name in taken or name.lower() == _COORDINATOR:
        problem = "is taken by a device or a group"
    if problem is not None:
        raise InvalidArguments(f"The {kind}'s name {problem}: {name!r}")
