import asyncio
import secrets
import shutil
import time
from typing import Annotated

from pydantic import Field
from shelter_core import (
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    RouteRequest,
    RouteResponse,
    action,
    query,
)

from shelter_zigbee.history import DAY
from shelter_zigbee.mqtt import AiomqttBroker, Broker
from shelter_zigbee.network import Bound, Cluster, ClusterName, NetworkMap
from shelter_zigbee.operations import (
    BACKUP_TIMEOUT,
    BIND_TIMEOUT,
    MAX_GROUP_ID,
    MAX_JOIN_SECONDS,
    MIN_GROUP_ID,
    NETWORK_MAP_TIMEOUT,
    GroupCreated,
)
from shelter_zigbee.pairing import Pairing
from shelter_zigbee.programs import (
    LOCALHOST,
    MQTT,
    Z2M,
    Which,
    find_mosquitto,
    find_z2m,
    mosquitto_unit,
    z2m_unit,
)
from shelter_zigbee.running import Entities, RunningNetwork
from shelter_zigbee.settings import ZigbeeSettings
from shelter_zigbee.status import RESTART_TIMEOUT, Status, Zigbee2mqtt
from shelter_zigbee.targets import Side, unbind_target

# 1 to 240 are a device's own endpoints, 241 to 254 are kept for Zigbee's uses (242 is Green
# Power's), and 255 is every endpoint at once.
type EndpointNumber = Annotated[int, Field(ge=1, le=254)]
type IeeeAddress = Annotated[str, Field(pattern=r"^0x[0-9a-f]{16}$")]
# A binding may name any group ID a device keeps, beyond those Zigbee2MQTT gives a new group.
type BoundGroupId = Annotated[int, Field(ge=1, le=0xFFFF)]


class Zigbee(Connection[ZigbeeSettings]):
    def __init__(
        self,
        host: ConnectionHost[ZigbeeSettings],
        broker: Broker | None = None,
        which: Which = shutil.which,
    ) -> None:
        super().__init__(host)
        self._broker = broker or AiomqttBroker(LOCALHOST, self.settings.mqtt_port)
        self._which = which
        self._network: RunningNetwork | None = None
        self._zigbee2mqtt = Zigbee2mqtt()
        self.route("backup", self._backup, timeout=BACKUP_TIMEOUT + 2)

    async def start(self) -> None:
        mosquitto = find_mosquitto(self.settings, self._which)
        z2m = find_z2m(self.settings, self._which)
        password = await self._password()
        files, data = self.processes.directory, self.processes.data_directory
        broker = mosquitto_unit(self.settings, mosquitto, files, data, password)
        await self.processes.ensure(MQTT, broker.argv, env=broker.env)
        radio = z2m_unit(self.settings, z2m, data, password)
        await self.processes.ensure(Z2M, radio.argv, env=radio.env)
        network = RunningNetwork(
            connection=self.id,
            broker=self._broker,
            password=password,
            entities=Entities(add=self.add, remove=self.remove),
            zigbee2mqtt=self._zigbee2mqtt,
            store=self.store,
            now=self.now,
            sleep_until=self.sleep_until,
            log=self.log,
        )
        self._network = network
        # First, so the timers are ready before the first message makes an entity.
        self.spawn(network.timers.run())
        self.spawn(network.link.run())
        self.spawn(network.readings.run())
        self.every(DAY, self._prune)

    async def health(self) -> str | None:
        if self._network is None:
            return None
        if self._network.link.problem is not None:
            return self._network.link.problem
        return self._zigbee2mqtt.problem()

    def now(self) -> float:
        return time.time()

    async def sleep_until(self, when: float) -> None:
        """The clock's seam for timers, as `now` is for the time: tests replace both."""
        await asyncio.sleep(max(0.0, when - self.now()))

    async def _prune(self) -> None:
        await self._running().readings.prune(self.settings.history_days)

    async def _password(self) -> str:
        if self.settings.mqtt_password is not None:
            return self.settings.mqtt_password.get_secret_value()
        password = secrets.token_urlsafe(32)
        await self.save_settings(mqtt_password=password)
        return password

    def _running(self) -> RunningNetwork:
        assert self._network is not None
        return self._network

    # -- pairing --

    @action("Open the network for new devices for 254 seconds", setup=True)
    async def permit_join(self) -> None:
        await self._running().pairing.open(MAX_JOIN_SECONDS, router=None)

    @action(
        "Let new devices join the network for a while. `router`: a zigbee.device entity id; "
        "then only devices near that router can join."
    )
    async def open_network(
        self,
        seconds: Annotated[int, Field(ge=1, le=MAX_JOIN_SECONDS)] = MAX_JOIN_SECONDS,
        router: str | None = None,
    ) -> None:
        await self._running().pairing.open(seconds, router)

    @action("Stop new devices from joining the network")
    async def close_network(self) -> None:
        await self._running().pairing.close()

    @action(
        "Add a Zigbee 3.0 install code, for a device that needs one to join. It is printed "
        "on the device or its box, often as a QR code.",
        agent=False,
    )
    async def add_install_code(
        self, code: Annotated[str, Field(min_length=1, max_length=200)]
    ) -> None:
        await self._running().pairing.add_install_code(code)

    @query(
        "Whether the network is open for new devices, until when and through which router, "
        "and the devices that joined since the connection started, each with its interview"
    )
    async def pairing(self) -> Pairing:
        return self._running().pairing.pairing()

    # -- Zigbee2MQTT --

    @query("Whether Zigbee2MQTT is online, restarts, or waits for a restart to apply a change")
    async def status(self) -> Status:
        devices = self._running().devices
        return self._zigbee2mqtt.status(
            restart_required=devices.restart_required, coordinator=devices.coordinator()
        )

    @action(
        "Restart Zigbee2MQTT alone, to apply a change that waits for it; the network stays "
        "and its devices come back. Ends once Zigbee2MQTT is back online.",
        timeout=RESTART_TIMEOUT + 2,
        # Every device is out of reach until Zigbee2MQTT is back: a person agrees first.
        confirm=True,
        ui=False,
    )
    async def restart(self) -> None:
        await self._zigbee2mqtt.restart(self._running().link.bridge)

    # -- groups --

    @action(
        "Create a Zigbee group, for lights or switches that change together. `group_id`: its "
        "Zigbee group ID; by default the lowest free one. A name Zigbee2MQTT refuses (one that "
        "starts or ends with /, holds a control character, ends with / and a number, or holds "
        "+ or #) or one a device or a group has is refused, as is an ID another group has."
    )
    async def create_group(
        self,
        name: Annotated[str, Field(min_length=1, max_length=100)],
        group_id: Annotated[int, Field(ge=MIN_GROUP_ID, le=MAX_GROUP_ID)] | None = None,
    ) -> GroupCreated:
        return await self._running().grouping.create(name, group_id)

    @action(
        "Rename a Zigbee group. `group`: a zigbee.group entity id. The name is checked as "
        "create_group checks it."
    )
    async def rename_group(
        self, group: str, name: Annotated[str, Field(min_length=1, max_length=100)]
    ) -> None:
        await self._running().grouping.rename(group, name)

    @action("Delete a Zigbee group. Its devices stay. `group`: a zigbee.group entity id.")
    async def delete_group(self, group: str) -> None:
        await self._running().grouping.delete(group)

    @action(
        "Add a light or a switch to a Zigbee group. `group`: a zigbee.group entity id; "
        "`member`: a zigbee.light or zigbee.switch entity id."
    )
    async def add_to_group(self, group: str, member: str) -> None:
        await self._running().grouping.add_member(group, member)

    @action(
        "Remove a light or a switch from a Zigbee group. `group`: a zigbee.group entity id; "
        "`member`: a zigbee.light or zigbee.switch entity id."
    )
    async def remove_from_group(self, group: str, member: str) -> None:
        await self._running().grouping.remove_member(group, member)

    # -- bindings --

    @action(
        "Bind a device to another or to a group, so it controls it directly, even while the "
        "hub is down: a remote to a light. `source`: an entity of the device that sends, such "
        "as a zigbee.remote; `to`: an entity of the device that receives, or a zigbee.group. "
        "`source_endpoint`, `to_endpoint`: an endpoint of the side's device by number, where "
        "its entity does not name one. `clusters`: what the binding carries; by default all "
        "that both sides have.",
        timeout=BIND_TIMEOUT + 2,
    )
    async def bind(
        self,
        source: str,
        to: str,
        clusters: list[Cluster] | None = None,
        source_endpoint: EndpointNumber | None = None,
        to_endpoint: EndpointNumber | None = None,
    ) -> Bound:
        return await self._running().bindings.bind(
            Side(source, source_endpoint), Side(to, to_endpoint), clusters
        )

    @action(
        "Remove a binding of a device to another or to a group. `source`, `to` and their "
        "endpoints as for bind. A target the network no longer lists as an entity is named "
        "instead by `to_address` (its IEEE address, with `to_endpoint`) or `to_group_id`, as "
        "the source's bindings show it; one of `to`, `to_address` and `to_group_id`. "
        "`clusters`: those to unbind, by Zigbee2MQTT's name, also one bind does not offer "
        "(such as genPowerCfg); by default those bind tries.",
        timeout=BIND_TIMEOUT + 2,
    )
    async def unbind(
        self,
        source: str,
        to: str | None = None,
        clusters: list[ClusterName] | None = None,
        source_endpoint: EndpointNumber | None = None,
        to_endpoint: EndpointNumber | None = None,
        to_address: IeeeAddress | None = None,
        to_group_id: BoundGroupId | None = None,
    ) -> Bound:
        target = unbind_target(to, to_endpoint, to_address, to_group_id)
        return await self._running().bindings.unbind(
            Side(source, source_endpoint), target, clusters
        )

    # -- the network --

    @query(
        "The mesh: every device and the links between them, with the quality of each. The "
        "scan takes up to 2 minutes and slows the network meanwhile.",
        timeout=NETWORK_MAP_TIMEOUT + 2,
    )
    async def network_map(self) -> NetworkMap:
        return await self._running().network_admin.scan()

    @query("The last network map scanned since the connection started; None before the first")
    async def last_network_map(self) -> NetworkMap | None:
        return self._running().network_admin.last_map

    async def _backup(self, request: RouteRequest) -> RouteResponse:
        """Zigbee2MQTT's data folder as a zip."""
        if self._network is None:
            raise ConnectionUnavailable("Zigbee2MQTT is not running")
        headers = {
            "content-type": "application/zip",
            "content-disposition": f'attachment; filename="{self.id}-zigbee2mqtt.zip"',
        }
        return RouteResponse(200, headers, await self._network.network_admin.backup())
