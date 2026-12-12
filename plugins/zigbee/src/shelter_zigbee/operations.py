from collections.abc import Callable, Sequence
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError
from shelter_core import InvalidArguments, OperationFailed, Value

from shelter_zigbee.bridge import Bridge
from shelter_zigbee.network import (
    Bound,
    Cluster,
    NetworkMap,
    read_backup,
    read_bound,
    read_network_map,
)
from shelter_zigbee.pairing import Joins, Pairing, check_install_code
from shelter_zigbee.targets import Side, Target, Targets, check_name

# A binding asks the device, one cluster after another.
BIND_TIMEOUT = 60.0
# The IDs Zigbee gives groups: 0 is none, and those above are reserved.
MIN_GROUP_ID = 1
MAX_GROUP_ID = 0xFFF7
# Z2M scans each router in turn: 10 s to 2 minutes.
NETWORK_MAP_TIMEOUT = 120.0
BACKUP_TIMEOUT = 30.0
# 255 would keep the network open until closed manually.
MAX_JOIN_SECONDS = 254


class GroupCreated(Value):
    group: str = Field(description="Its zigbee.group entity id, once bridge/groups lists it")
    group_id: int


class _RawCreated(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    id: int


class BindingOperations:
    def __init__(self, bridge: Bridge, targets: Targets) -> None:
        self._bridge = bridge
        self._targets = targets

    async def bind(self, source: Side, to: Side, clusters: Sequence[Cluster] | None) -> Bound:
        return await self._binding("device/bind", source, to, clusters)

    async def unbind(self, source: Side, to: Target, clusters: Sequence[str] | None) -> Bound:
        return await self._binding("device/unbind", source, to, clusters)

    async def _binding(
        self, topic: str, source: Side, to: Target, clusters: Sequence[str] | None
    ) -> Bound:
        payload = self._targets.binding(source, to, clusters)
        return read_bound(await self._bridge.request(topic, payload, timeout=BIND_TIMEOUT))


class GroupOperations:
    def __init__(self, bridge: Bridge, targets: Targets) -> None:
        self._bridge = bridge
        self._targets = targets

    async def create(self, name: str, group_id: int | None) -> GroupCreated:
        check_name("group", name, self._targets.names_taken())
        payload: dict[str, str | int] = {"friendly_name": name}
        if group_id is not None:
            if group_id in self._targets.group_ids_taken():
                raise InvalidArguments(f"The group ID {group_id} is taken by another group")
            payload["id"] = group_id
        data = await self._bridge.request("group/add", payload)
        try:
            created = _RawCreated.model_validate(data)
        except ValidationError as err:
            raise OperationFailed(
                f"Zigbee2MQTT's answer to a new group does not read: {err}"
            ) from None
        return GroupCreated(group=self._targets.group_entity(created.id), group_id=created.id)

    async def rename(self, group: str, name: str) -> None:
        found = self._targets.group(group)
        check_name("group", name, self._targets.names_taken())
        await self._bridge.request(
            "group/rename", {"from": found.description.friendly_name, "to": name}
        )

    async def delete(self, group: str) -> None:
        found = self._targets.group(group)
        await self._bridge.request("group/remove", {"id": found.description.friendly_name})

    async def add_member(self, group: str, member: str) -> None:
        await self._bridge.request("group/members/add", self._targets.membership(group, member))

    async def remove_member(self, group: str, member: str) -> None:
        await self._bridge.request("group/members/remove", self._targets.membership(group, member))


class NetworkOperations:
    def __init__(
        self,
        bridge: Bridge,
        targets: Targets,
        now: Callable[[], float],
        heard: Callable[[str, float], None],
    ) -> None:
        """`heard` takes a device's IEEE address and when the coordinator last heard it."""
        self._bridge = bridge
        self._targets = targets
        self._now = now
        self._heard = heard
        self.last_map: NetworkMap | None = None

    async def scan(self) -> NetworkMap:
        data = await self._bridge.request(
            "networkmap", {"type": "raw", "routes": False}, timeout=NETWORK_MAP_TIMEOUT
        )
        self.last_map = read_network_map(data, self._targets.device_entity, self._now())
        for node in self.last_map.nodes:
            if node.last_seen is not None:
                self._heard(node.ieee_address, node.last_seen)
        return self.last_map

    async def backup(self) -> bytes:
        return read_backup(await self._bridge.request("backup", {}, timeout=BACKUP_TIMEOUT))


class PairingOperations:
    def __init__(self, bridge: Bridge, targets: Targets, joins: Joins) -> None:
        self._bridge = bridge
        self._targets = targets
        self._joins = joins

    async def open(self, seconds: int, router: str | None) -> None:
        payload: dict[str, JsonValue] = {"time": seconds}
        if router is not None:
            payload["device"] = self._targets.router(router)
        await self._bridge.request("permit_join", payload)
        self._joins.asked(router)

    async def close(self) -> None:
        await self._bridge.request("permit_join", {"time": 0})
        self._joins.asked(router=None)

    async def add_install_code(self, code: str) -> None:
        await self._bridge.request("install_code/add", {"value": check_install_code(code)})

    def pairing(self) -> Pairing:
        return self._joins.pairing(self._targets.device_entity)
