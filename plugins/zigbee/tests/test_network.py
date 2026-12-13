import io
import zipfile
from pathlib import Path

import pytest
from hub_http import bearer, http_client, hub_app
from pydantic import JsonValue
from shelter_core import InvalidArguments, OperationFailed
from shelter_zigbee.entities import device
from shelter_zigbee.entities.device import FirmwareStarted
from shelter_zigbee.entities.device_state import FirmwareCheck, FirmwareUpdate
from shelter_zigbee.entities.endpoints import (
    Binding,
    DeviceEndpoint,
    EndpointTarget,
    GroupTarget,
)
from shelter_zigbee.network import Bound, MapLink, NetworkMap
from z2m_double import BACKUP, COORDINATOR, fixture
from zigbee_home import START, Network, network, until

BULB = fixture("colour_bulb")
DIMMER = fixture("dimmer")
PLUG = fixture("metered_plug")
MOTION = fixture("motion_sensor")
REMOTE = fixture("remote")
LEAK = fixture("leak_sensor")
SWITCH = fixture("two_gang_switch")
UNKNOWN = "0x00158d00010000ff"
ISO_SEEN = "2027-01-15T07:00:00+00:00"
SEEN = START - 3600
OLD_ISO = "2027-01-15T06:00:00+00:00"
# A month ahead of the hub's clock: a simulator's fixture, or a skewed clock.
AHEAD_ISO = "2027-02-15T08:00:00+00:00"


def entity(ieee_address: str, suffix: str = "") -> str:
    return f"zigbee.{ieee_address}{suffix}"


def bindings_of(net: Network) -> list[Binding]:
    """The bindings of the remote's first endpoint."""
    return net.device(REMOTE.ieee_address).endpoints[0].bindings


def update_of(net: Network, ieee_address: str) -> FirmwareUpdate | None:
    return net.device(ieee_address).info.update


# -- bindings --


async def test_a_devices_state_lists_its_endpoints_with_their_clusters_and_bindings(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        endpoints = net.device(MOTION.ieee_address).endpoints

        to_hub = EndpointTarget(ieee_address=COORDINATOR, endpoint=1, coordinator=True)
        assert endpoints == [
            DeviceEndpoint(
                endpoint=1,
                name="ep1",
                input_clusters=["genBasic"],
                output_clusters=[
                    "genBasic",
                    "genIdentify",
                    "genGroups",
                    "genScenes",
                    "genOnOff",
                    "genLevelCtrl",
                ],
                bindings=[
                    Binding(
                        cluster="genOnOff",
                        target=EndpointTarget(
                            ieee_address=DIMMER.ieee_address, endpoint=1, coordinator=False
                        ),
                    )
                ],
            ),
            DeviceEndpoint(
                endpoint=2,
                name=None,
                input_clusters=[
                    "genBasic",
                    "genPowerCfg",
                    "genIdentify",
                    "msIlluminanceMeasurement",
                    "msTemperatureMeasurement",
                    "msOccupancySensing",
                ],
                output_clusters=["genOta"],
                bindings=[
                    Binding(cluster="genPowerCfg", target=to_hub),
                    Binding(cluster="msOccupancySensing", target=to_hub),
                    Binding(cluster="msIlluminanceMeasurement", target=to_hub),
                    Binding(cluster="msTemperatureMeasurement", target=to_hub),
                ],
            ),
        ]
        assert [e.name for e in net.device(SWITCH.ieee_address).endpoints] == [
            "left",
            "right",
            None,
            None,
        ]


async def test_a_binding_of_a_target_of_another_shape_is_left_out(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        remote = next(d for d in net.z2m.devices if d.ieee_address == REMOTE.ieee_address)
        remote.bindings(1).append({"cluster": "genOnOff", "target": {"type": "scene"}})
        remote.bindings(1).append({"cluster": "genOnOff", "target": {"type": "group", "id": 1}})
        await net.z2m.publish_devices()

        to_group = Binding(cluster="genOnOff", target=GroupTarget(group_id=1))
        await until(lambda: to_group in bindings_of(net))
        assert [b.cluster for b in bindings_of(net)] == [
            "genOnOff",
            "genLevelCtrl",
            "genScenes",
            "genOnOff",
        ]


async def test_a_binding_shows_on_its_source_device_until_it_is_unbound(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        args: dict[str, JsonValue] = {
            "source": entity(REMOTE.ieee_address),
            "to": "zigbee.group-1",
            "clusters": ["genOnOff"],
            "source_endpoint": 1,
        }
        to_group = Binding(cluster="genOnOff", target=GroupTarget(group_id=1))

        await net.hub.call("zigbee", "zigbee.bind", args)
        await until(lambda: to_group in bindings_of(net))

        await net.hub.call("zigbee", "zigbee.unbind", args)
        await until(lambda: to_group not in bindings_of(net))
        assert len(bindings_of(net)) == 3


async def test_unbind_takes_a_cluster_bind_does_not_offer(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        args: dict[str, JsonValue] = {
            "source": entity(REMOTE.ieee_address),
            "to": "zigbee.group-1",
            "clusters": ["genPowerCfg"],
            "source_endpoint": 2,
        }

        bound = await net.hub.call("zigbee", "zigbee.unbind", args)

        assert net.z2m.request("device/unbind") == [
            {
                "from": REMOTE.ieee_address,
                "from_endpoint": 2,
                "to": "Downstairs",
                "clusters": ["genPowerCfg"],
            }
        ]
        assert bound == Bound(clusters=["genPowerCfg"], failed=[])


@pytest.mark.parametrize("cluster", ["", "gen OnOff", "genOnOff/1", "#"])
async def test_unbind_refuses_a_word_that_is_no_cluster(tmp_path: Path, cluster: str) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(
                "zigbee",
                "zigbee.unbind",
                {
                    "source": entity(REMOTE.ieee_address),
                    "to": "zigbee.group-1",
                    "clusters": [cluster],
                },
            )
        assert net.z2m.request("device/unbind") == []


async def test_unbind_takes_a_device_by_its_address_and_endpoint(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        to_bulb: dict[str, JsonValue] = {
            "source": entity(REMOTE.ieee_address),
            "source_endpoint": 1,
            "clusters": ["genOnOff"],
        }
        await net.hub.call(
            "zigbee", "zigbee.bind", {**to_bulb, "to": entity(BULB.ieee_address), "to_endpoint": 11}
        )

        bound = await net.hub.call(
            "zigbee",
            "zigbee.unbind",
            {**to_bulb, "to_address": BULB.ieee_address, "to_endpoint": 11},
        )

        assert net.z2m.request("device/unbind") == [
            {
                "from": REMOTE.ieee_address,
                "from_endpoint": 1,
                "to": BULB.ieee_address,
                "to_endpoint": 11,
                "clusters": ["genOnOff"],
            }
        ]
        assert bound == Bound(clusters=["genOnOff"], failed=[])


async def test_unbind_takes_a_group_by_its_id(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        to_group = Binding(cluster="genOnOff", target=GroupTarget(group_id=1))
        args: dict[str, JsonValue] = {
            "source": entity(REMOTE.ieee_address),
            "source_endpoint": 1,
            "clusters": ["genOnOff"],
        }
        await net.hub.call("zigbee", "zigbee.bind", {**args, "to": "zigbee.group-1"})
        await until(lambda: to_group in bindings_of(net))

        await net.hub.call("zigbee", "zigbee.unbind", {**args, "to_group_id": 1})

        assert net.z2m.request("device/unbind") == [
            {"from": REMOTE.ieee_address, "from_endpoint": 1, "to": 1, "clusters": ["genOnOff"]}
        ]
        await until(lambda: to_group not in bindings_of(net))


async def test_unbind_sends_an_address_the_network_does_not_list_for_zigbee2mqtt_to_judge(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(OperationFailed, match="does not exist"):
            await net.hub.call(
                "zigbee",
                "zigbee.unbind",
                {"source": entity(REMOTE.ieee_address), "to_address": UNKNOWN, "to_endpoint": 1},
            )
        assert net.z2m.request("device/unbind") == [
            {"from": REMOTE.ieee_address, "to": UNKNOWN, "to_endpoint": 1}
        ]


@pytest.mark.parametrize(
    ("target", "error"),
    [
        ({}, "names no target"),
        ({"to": "zigbee.group-1", "to_group_id": 1}, "more than one target"),
        ({"to_address": BULB.ieee_address, "to_group_id": 1}, "more than one target"),
        ({"to_address": BULB.ieee_address}, "needs to_endpoint"),
        ({"to_group_id": 1, "to_endpoint": 1}, "a group has no endpoints"),
        ({"to_address": "Hall bulb", "to_endpoint": 11}, "to_address: String should match"),
        ({"to_group_id": 0}, "to_group_id: Input should be greater"),
    ],
    ids=[
        "none",
        "an entity and a group",
        "an address and a group",
        "an address without its endpoint",
        "a group with an endpoint",
        "a name for an address",
        "a group ID out of range",
    ],
)
async def test_unbind_takes_one_target(
    tmp_path: Path, target: dict[str, JsonValue], error: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match=error):
            await net.hub.call(
                "zigbee", "zigbee.unbind", {"source": entity(REMOTE.ieee_address), **target}
            )
        assert net.z2m.request("device/unbind") == []


async def test_bind_takes_each_sides_endpoint_by_number(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(
            "zigbee",
            "zigbee.bind",
            {
                "source": entity(MOTION.ieee_address),
                "source_endpoint": 1,
                "to": entity(BULB.ieee_address),
                "to_endpoint": 11,
            },
        )

        assert net.z2m.request("device/bind") == [
            {
                "from": MOTION.ieee_address,
                "from_endpoint": 1,
                "to": BULB.ieee_address,
                "to_endpoint": 11,
            }
        ]


@pytest.mark.parametrize(
    ("args", "error"),
    [
        (
            {
                "source": entity(REMOTE.ieee_address),
                "source_endpoint": 9,
                "to": entity(BULB.ieee_address),
            },
            "has no endpoint 9",
        ),
        (
            {
                "source": entity(REMOTE.ieee_address),
                "to": entity(BULB.ieee_address),
                "to_endpoint": 1,
            },
            "has no endpoint 1",
        ),
        (
            {"source": entity(REMOTE.ieee_address), "to": "zigbee.group-1", "to_endpoint": 1},
            "a group has no endpoints",
        ),
        (
            {
                "source": entity(SWITCH.ieee_address, "-switch-left"),
                "source_endpoint": 2,
                "to": entity(BULB.ieee_address),
            },
            "is endpoint left",
        ),
    ],
)
async def test_a_binding_refuses_an_endpoint_that_is_not_the_sides(
    tmp_path: Path, args: dict[str, JsonValue], error: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match=error):
            await net.hub.call("zigbee", "zigbee.bind", args)
        assert net.z2m.request("device/bind") == []


@pytest.mark.parametrize(
    ("args", "sent", "clusters"),
    [
        (
            {"source": entity(REMOTE.ieee_address, "-remote"), "to": entity(BULB.ieee_address)},
            {"from": REMOTE.ieee_address, "to": BULB.ieee_address},
            ["genScenes", "genOnOff", "genLevelCtrl"],
        ),
        (
            {
                "source": entity(REMOTE.ieee_address),
                "to": entity(SWITCH.ieee_address, "-switch-left"),
                "clusters": ["genOnOff"],
            },
            {
                "from": REMOTE.ieee_address,
                "to": SWITCH.ieee_address,
                "to_endpoint": "left",
                "clusters": ["genOnOff"],
            },
            ["genOnOff"],
        ),
        (
            {
                "source": entity(SWITCH.ieee_address, "-switch-left"),
                "to": entity(DIMMER.ieee_address),
            },
            {"from": SWITCH.ieee_address, "from_endpoint": "left", "to": DIMMER.ieee_address},
            ["genScenes"],
        ),
        (
            {"source": entity(REMOTE.ieee_address, "-remote"), "to": "zigbee.group-1"},
            {"from": REMOTE.ieee_address, "to": "Downstairs"},
            ["genScenes", "genOnOff", "genLevelCtrl"],
        ),
    ],
)
async def test_bind_and_unbind_send_the_endpoints_and_give_the_clusters(
    tmp_path: Path, args: dict[str, JsonValue], sent: dict[str, JsonValue], clusters: list[str]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        for op, topic in (("bind", "device/bind"), ("unbind", "device/unbind")):
            bound = await net.hub.call("zigbee", f"zigbee.{op}", args)

            assert net.z2m.request(topic) == [sent]
            assert bound == Bound(clusters=clusters, failed=[])


async def test_a_refused_binding_is_operation_failed(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        # The leak sensor serves no cluster the remote sends.
        with pytest.raises(OperationFailed, match="Nothing to bind"):
            await net.hub.call(
                "zigbee",
                "zigbee.bind",
                {"source": entity(REMOTE.ieee_address), "to": entity(LEAK.ieee_address)},
            )


@pytest.mark.parametrize(
    ("source", "to"),
    [
        ("zigbee.group-1", entity(BULB.ieee_address)),
        (entity(REMOTE.ieee_address), "zigbee.0x0000000000000bad"),
        ("other.0x00158d000100000c", entity(BULB.ieee_address)),
    ],
)
async def test_a_binding_takes_only_devices_of_the_network_and_a_group_as_target(
    tmp_path: Path, source: str, to: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match="not a device of this network"):
            await net.hub.call("zigbee", "zigbee.bind", {"source": source, "to": to})
        assert net.z2m.request("device/bind") == []


# -- firmware --


async def test_check_firmware_gives_the_answer_and_the_device_shows_it(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        found = await net.hub.call(entity(BULB.ieee_address), "zigbee.device.check_firmware")

        assert found == FirmwareCheck(update_available=True, release_notes="Fixes")
        assert net.z2m.request("device/ota_update/check") == [{"id": BULB.ieee_address}]
        await until(lambda: update_of(net, BULB.ieee_address) is not None)
        assert update_of(net, BULB.ieee_address) == FirmwareUpdate(
            state="available", installed_version=1, latest_version=2
        )


async def test_an_update_returns_once_it_runs_and_the_device_follows_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(device, "UPDATE_REFUSED_WITHIN", 0.05)
    async with network(tmp_path) as net:
        await net.add()

        started = await net.hub.call(
            entity(BULB.ieee_address), "zigbee.device.update_firmware", confirmed=True
        )

        assert started == FirmwareStarted(scheduled=False)
        assert net.z2m.request("device/ota_update/update") == [{"id": BULB.ieee_address}]
        await until(lambda: update_of(net, BULB.ieee_address) is not None)
        update = update_of(net, BULB.ieee_address)
        assert update is not None and update.state == "updating" and update.progress == 0


async def test_an_update_refused_at_once_is_operation_failed(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.failing["device/ota_update/update"] = "No image currently available"

        with pytest.raises(OperationFailed, match="No image"):
            await net.hub.call(
                entity(BULB.ieee_address), "zigbee.device.update_firmware", confirmed=True
            )


async def test_an_update_of_a_battery_device_is_scheduled_and_aborting_unschedules_it(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        target = entity(MOTION.ieee_address)

        started = await net.hub.call(target, "zigbee.device.update_firmware", confirmed=True)

        assert started == FirmwareStarted(scheduled=True)
        assert net.z2m.request("device/ota_update/schedule") == [{"id": MOTION.ieee_address}]
        assert net.z2m.request("device/ota_update/update") == []
        await until(lambda: update_of(net, MOTION.ieee_address) is not None)

        await net.hub.call(target, "zigbee.device.abort_firmware")

        assert net.z2m.request("device/ota_update/unschedule") == [{"id": MOTION.ieee_address}]
        assert net.z2m.request("device/ota_update/update/abort") == []


async def test_abort_stops_a_running_update_and_maps_a_refusal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(device, "UPDATE_REFUSED_WITHIN", 0.05)
    async with network(tmp_path) as net:
        await net.add()
        target = entity(BULB.ieee_address)
        await net.hub.call(target, "zigbee.device.update_firmware", confirmed=True)

        await net.hub.call(target, "zigbee.device.abort_firmware")

        assert net.z2m.request("device/ota_update/update/abort") == [{"id": BULB.ieee_address}]
        net.z2m.failing["device/ota_update/update/abort"] = "No OTA in progress"
        with pytest.raises(OperationFailed, match="No OTA in progress"):
            await net.hub.call(target, "zigbee.device.abort_firmware")


async def test_a_failed_check_is_operation_failed(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.failing["device/ota_update/check"] = "does not support OTA updates"

        with pytest.raises(OperationFailed, match="does not support OTA"):
            await net.hub.call(entity(BULB.ieee_address), "zigbee.device.check_firmware")


# -- last seen --


async def test_last_seen_is_when_the_coordinator_last_heard_the_device(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        # A retained state is from before: it says nothing of when the device was heard.
        assert net.device(BULB.ieee_address).last_seen is None

        net.clock.move_to(START + 30)
        await net.z2m.publish("Living room lamp", {"state": "ON"})
        await until(lambda: net.device(BULB.ieee_address).last_seen == START + 30)

        # Zigbee2MQTT's own time, when it sends one, is the time.
        await net.z2m.publish("Living room lamp", {"state": "OFF", "last_seen": ISO_SEEN})
        await until(lambda: net.device(BULB.ieee_address).last_seen == SEEN)


async def test_a_network_scan_fills_in_when_each_device_was_last_heard(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.clock.move_to(START + 30)
        await net.z2m.publish("Hall motion", {"occupancy": False})
        await until(lambda: net.device(MOTION.ieee_address).last_seen == START + 30)

        await net.hub.call("zigbee", "zigbee.network_map")

        assert net.device(BULB.ieee_address).last_seen == START - 60
        assert net.device(PLUG.ieee_address).last_seen == START - 100
        # The scan's is older than what the connection heard since: the later stays.
        assert net.device(MOTION.ieee_address).last_seen == START + 30


async def test_a_scan_replaces_an_older_last_seen_of_zigbee2mqtt_s(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        # Zigbee2MQTT's own, ISO 8601, from before the scan heard the lamp.
        await net.z2m.publish("Living room lamp", {"state": "ON", "last_seen": OLD_ISO})
        await until(lambda: net.device(BULB.ieee_address).last_seen == START - 7200)

        await net.hub.call("zigbee", "zigbee.network_map")

        assert net.device(BULB.ieee_address).last_seen == START - 60


async def test_a_last_seen_ahead_of_the_hubs_clock_is_now_until_fresher_news(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.clock.move_to(START - 600)
        # It reads as the hub's time when it came, never as a time to come.
        await net.z2m.publish("Living room lamp", {"state": "ON", "last_seen": AHEAD_ISO})
        await until(lambda: net.device(BULB.ieee_address).last_seen == START - 600)

        # A scan that heard the lamp later replaces it.
        net.clock.move_to(START)
        await net.hub.call("zigbee", "zigbee.network_map")
        assert net.device(BULB.ieee_address).last_seen == START - 60

        # So does a message, and its own time ahead is now too.
        net.clock.move_to(START + 300)
        await net.z2m.publish("Living room lamp", {"state": "OFF", "last_seen": AHEAD_ISO})
        await until(lambda: net.device(BULB.ieee_address).last_seen == START + 300)


async def test_a_scan_s_time_ahead_of_the_hubs_clock_is_now(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.clock.move_to(START - 1000)

        scanned = await net.hub.call("zigbee", "zigbee.network_map")

        assert net.device(BULB.ieee_address).last_seen == START - 1000
        assert isinstance(scanned, NetworkMap)
        bulb = next(n for n in scanned.nodes if n.ieee_address == BULB.ieee_address)
        assert bulb.last_seen == START - 1000


# -- the network map --


async def test_the_network_map_reads_zigbee2mqtts_raw_scan(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        found = await net.hub.call("zigbee", "zigbee.network_map")

        assert net.z2m.request("networkmap") == [{"type": "raw", "routes": False}]
        assert isinstance(found, NetworkMap)
        nodes = {node.ieee_address: node for node in found.nodes}
        assert list(nodes) == [
            COORDINATOR,
            BULB.ieee_address,
            PLUG.ieee_address,
            MOTION.ieee_address,
            UNKNOWN,
        ]
        assert nodes[COORDINATOR].entity is None
        assert nodes[COORDINATOR].last_seen is None
        bulb = nodes[BULB.ieee_address]
        assert bulb.entity == entity(BULB.ieee_address)
        assert (bulb.name, bulb.type, bulb.network_address) == ("Living room lamp", "Router", 4097)
        assert (bulb.model, bulb.vendor) == ("9290022166", "Philips")
        assert bulb.last_seen == START - 60
        assert nodes[PLUG.ieee_address].failed == ["lqi"]
        # Not in bridge/devices: the network knows it, the connection does not yet.
        assert nodes[UNKNOWN].entity is None
        assert found.links == [
            MapLink(
                source=BULB.ieee_address,
                target=COORDINATOR,
                link_quality=168,
                depth=1,
                relationship="sibling",
            ),
            MapLink(
                source=COORDINATOR,
                target=BULB.ieee_address,
                link_quality=172,
                depth=0,
                relationship="parent",
            ),
            MapLink(
                source=MOTION.ieee_address,
                target=BULB.ieee_address,
                link_quality=96,
                depth=2,
                relationship="child",
            ),
            MapLink(
                source=PLUG.ieee_address,
                target=BULB.ieee_address,
                link_quality=40,
                depth=15,
                relationship="other",
            ),
        ]


async def test_a_failed_scan_is_operation_failed(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.failing["networkmap"] = "Failed to execute LQI"

        with pytest.raises(OperationFailed, match="LQI"):
            await net.hub.call("zigbee", "zigbee.network_map")


async def test_the_map_keeps_its_scan_time_and_the_last_scan_stays_until_a_new_one(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert await net.hub.call("zigbee", "zigbee.last_network_map") is None

        net.clock.now = START + 30
        found = await net.hub.call("zigbee", "zigbee.network_map")
        net.clock.now = START + 90

        assert isinstance(found, NetworkMap)
        assert found.scanned_at == START + 30
        assert await net.hub.call("zigbee", "zigbee.last_network_map") == found
        net.z2m.failing["networkmap"] = "Failed to execute LQI"
        with pytest.raises(OperationFailed):
            await net.hub.call("zigbee", "zigbee.network_map")
        assert await net.hub.call("zigbee", "zigbee.last_network_map") == found


# -- the backup --


async def test_the_backup_route_gives_an_owner_zigbee2mqtts_data_as_a_zip(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net, http_client(hub_app(net.hub)) as http:
        await net.add()

        answer = await http.get("/c/zigbee/backup", headers=await bearer(net.hub))

        assert answer.status_code == 200
        assert answer.headers["content-type"] == "application/zip"
        assert "attachment" in answer.headers["content-disposition"]
        with zipfile.ZipFile(io.BytesIO(answer.content)) as archive:
            assert {name: archive.read(name) for name in archive.namelist()} == BACKUP
        assert net.z2m.request("backup") == [{}]


async def test_the_backup_route_refuses_a_guest(tmp_path: Path) -> None:
    async with network(tmp_path) as net, http_client(hub_app(net.hub)) as http:
        await net.add()

        answer = await http.get("/c/zigbee/backup", headers=await bearer(net.hub, "guest"))

        assert answer.status_code == 403
        assert net.z2m.request("backup") == []


async def test_a_failed_backup_is_a_bad_gateway(tmp_path: Path) -> None:
    async with network(tmp_path) as net, http_client(hub_app(net.hub)) as http:
        await net.add()
        net.z2m.failing["backup"] = "Failed to back up the adapter"

        answer = await http.get("/c/zigbee/backup", headers=await bearer(net.hub))

        assert answer.status_code == 502
