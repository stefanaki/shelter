import asyncio
from collections.abc import Callable
from pathlib import Path
from typing import Literal

import pytest
from pydantic import BaseModel, JsonValue
from shelter_core import ConfirmationRequired, InvalidArguments, OperationFailed, OperationTimeout
from shelter_zigbee import PLUGIN, pairing, status
from shelter_zigbee.pairing import Join, Pairing
from shelter_zigbee.status import Status
from z2m_double import COORDINATOR, fixture
from zigbee_home import START, Network, network, until

BULB = fixture("colour_bulb")
REMOTE = fixture("remote")
DOOR = fixture("door_sensor")
INTERVIEW_ERROR = "Interview failed because can not get node descriptor ('0x00158d0004a1b2c3')"


class RefusedCode(BaseModel):
    code: str
    why: Literal["format", "key", "long"]


class InstallCodes(BaseModel):
    accepted: list[str]
    refused: list[RefusedCode]


def entity(ieee_address: str) -> str:
    return f"zigbee.{ieee_address}"


async def pairing_of(net: Network) -> Pairing:
    found = await net.hub.call("zigbee", "zigbee.pairing")
    assert isinstance(found, Pairing)
    return found


async def status_of(net: Network) -> Status:
    found = await net.hub.call("zigbee", "zigbee.status")
    assert isinstance(found, Status)
    return found


async def until_pairing(net: Network, check: Callable[[Pairing], object]) -> Pairing:
    """The pairing once `check(pairing)` holds."""
    found = await pairing_of(net)
    async with asyncio.timeout(2.0):
        while not check(found):
            await asyncio.sleep(0.005)
            found = await pairing_of(net)
    return found


async def joined(net: Network, device: str, *, failure: str | None = None) -> Join:
    """A recorded device that the network does not know joins; its join once it ends."""
    newcomer = fixture(device)
    net.z2m.devices.remove(next(d for d in net.z2m.devices if d.name == device))
    await net.z2m.publish_devices()
    await until(lambda: not net.known(newcomer.ieee_address))
    await net.z2m.join(newcomer, failure=failure)
    found = await until_pairing(
        net,
        lambda p: (
            p.joins
            and p.joins[0].ieee_address == newcomer.ieee_address
            and p.joins[0].interview in ("successful", "failed")
        ),
    )
    return found.joins[0]


# -- the operations --


@pytest.mark.parametrize(
    ("op", "args", "topic", "sent"),
    [
        ("permit_join", {}, "permit_join", {"time": 254}),
        ("open_network", {"seconds": 60}, "permit_join", {"time": 60}),
        (
            "open_network",
            {"router": entity(BULB.ieee_address)},
            "permit_join",
            {"time": 254, "device": BULB.ieee_address},
        ),
        ("close_network", {}, "permit_join", {"time": 0}),
        (
            "add_install_code",
            {"code": "Z:286DCD0000187FB7$I:52DDFBC6C4E4AFF51C1C8CB2BE0E7DE9C8A9%G$M:Ubisys"},
            "install_code/add",
            {"value": "Z:286DCD0000187FB7$I:52DDFBC6C4E4AFF51C1C8CB2BE0E7DE9C8A9%G$M:Ubisys"},
        ),
        ("restart", {}, "restart", {}),
    ],
)
async def test_each_operation_sends_its_request_and_maps_a_failure(
    tmp_path: Path, op: str, args: dict[str, JsonValue], topic: str, sent: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call("zigbee", f"zigbee.{op}", args, confirmed=True)

        assert net.z2m.request(topic) == [sent]
        net.z2m.failing[topic] = "not now"
        with pytest.raises(OperationFailed, match="not now"):
            await net.hub.call("zigbee", f"zigbee.{op}", args, confirmed=True)


async def test_the_network_opens_only_through_a_router(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match="not a router"):
            await net.hub.call(
                "zigbee", "zigbee.open_network", {"router": entity(REMOTE.ieee_address)}
            )
        assert net.z2m.request("permit_join") == []


async def test_a_device_that_joins_or_leaves_adds_or_removes_its_entity(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        newcomer = net.z2m.devices.pop()
        await net.z2m.publish_devices()
        await net.add()
        assert not net.known(newcomer.ieee_address)

        await net.z2m.join(newcomer)

        await until(lambda: net.known(newcomer.ieee_address))
        await until(lambda: net.device(newcomer.ieee_address).info.model is not None)
        assert net.device(newcomer.ieee_address).info.interview_state == "SUCCESSFUL"

        await net.z2m.leave(newcomer.ieee_address)

        await until(lambda: not net.known(newcomer.ieee_address))


# -- install codes --


# As zigbee-herdsman reads them: the widely used QR code, pipes, Aqara's, Hue's, and the 95
# and 91 characters of a printed code; each key with its CRC or without. The UI's check reads
# the same file, so the two cannot drift.
INSTALL_CODES = InstallCodes.model_validate_json(
    (Path(__file__).parent / "install_codes.json").read_bytes()
)
WHY = {
    "format": "not a format Zigbee2MQTT reads",
    "key": "key of 6, 8, 12 or 16 bytes",
    "long": "at most 200 characters",
}


@pytest.mark.parametrize("code", INSTALL_CODES.accepted)
async def test_an_install_code_in_a_format_zigbee2mqtt_reads_is_sent_trimmed(
    tmp_path: Path, code: str
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call("zigbee", "zigbee.add_install_code", {"code": code})

        assert net.z2m.request("install_code/add") == [{"value": code.strip()}]


@pytest.mark.parametrize("refused", INSTALL_CODES.refused)
async def test_an_install_code_zigbee2mqtt_cannot_read_is_refused_before_it_is_sent(
    tmp_path: Path, refused: RefusedCode
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments, match=WHY[refused.why]):
            await net.hub.call("zigbee", "zigbee.add_install_code", {"code": refused.code})
        assert net.z2m.request("install_code/add") == []


# -- the window --


async def test_the_window_says_when_it_closes_and_the_router_it_goes_through(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert await pairing_of(net) == Pairing(open=False, ends_at=None, router=None, joins=[])

        await net.hub.call(
            "zigbee", "zigbee.open_network", {"seconds": 60, "router": entity(BULB.ieee_address)}
        )

        found = await until_pairing(net, lambda p: p.open)
        assert (found.ends_at, found.router) == (START + 60, entity(BULB.ieee_address))

        await net.hub.call("zigbee", "zigbee.open_network", {"seconds": 120})

        found = await until_pairing(net, lambda p: p.ends_at == START + 120)
        assert found.router is None

        await net.hub.call("zigbee", "zigbee.close_network")

        found = await until_pairing(net, lambda p: not p.open)
        assert (found.ends_at, found.router) == (None, None)


async def test_a_window_opened_elsewhere_goes_through_every_router(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.hub.call(
            "zigbee", "zigbee.open_network", {"seconds": 60, "router": entity(BULB.ieee_address)}
        )
        await until_pairing(net, lambda p: p.router is not None)
        await net.z2m.publish("bridge/info", {**net.z2m.info, "permit_join": False}, retain=True)
        await until_pairing(net, lambda p: not p.open)

        await net.z2m.publish(
            "bridge/info",
            {**net.z2m.info, "permit_join": True, "permit_join_end": (START + 30) * 1000},
            retain=True,
        )

        found = await until_pairing(net, lambda p: p.open)
        assert (found.ends_at, found.router) == (START + 30, None)


# -- the joins --


async def test_a_join_shows_its_interview_and_its_device(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.clock.now = START + 5

        join = await joined(net, "door_sensor")

        assert join == Join(
            ieee_address=DOOR.ieee_address,
            name=DOOR.ieee_address,
            entity=entity(DOOR.ieee_address),
            joined_at=START + 5,
            interview="successful",
            interview_started_at=START + 5,
            interview_ended_at=START + 5,
            supported=True,
            failure=None,
            left_at=None,
        )


async def test_a_failed_interview_says_why_as_zigbee_herdsman_logged_it(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        join = await joined(net, "door_sensor", failure=INTERVIEW_ERROR)

        assert join.interview == "failed"
        assert join.failure == (
            f"Interview failed for '{DOOR.ieee_address} with error 'Error: {INTERVIEW_ERROR}'"
        )
        assert join.supported is None
        assert join.entity == entity(DOOR.ieee_address)


async def test_a_retried_interview_moves_the_join_on(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await joined(net, "door_sensor", failure=INTERVIEW_ERROR)
        net.clock.now = START + 40

        await net.z2m.interview(DOOR)

        found = await until_pairing(net, lambda p: p.joins[0].interview == "successful")
        assert [j.ieee_address for j in found.joins] == [DOOR.ieee_address]
        join = found.joins[0]
        assert (join.joined_at, join.interview_started_at) == (START, START + 40)
        assert (join.failure, join.supported) == (None, True)


async def test_a_failure_s_reason_is_the_first_error_about_the_device_in_its_interview(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        data: dict[str, JsonValue] = {
            "ieee_address": DOOR.ieee_address,
            "friendly_name": "Front door",
        }
        await net.z2m.publish("bridge/event", {"type": "device_joined", "data": data})
        await net.z2m.publish(
            "bridge/event", {"type": "device_interview", "data": {**data, "status": "started"}}
        )
        await net.z2m.log(f"Publish 'set' to '{BULB.ieee_address}' failed")
        await net.z2m.log(
            "Failed to interview 'Front door', device has not successfully been paired"
        )
        await net.z2m.log(f"Interview failed for '{DOOR.ieee_address}'")

        await net.z2m.publish(
            "bridge/event", {"type": "device_interview", "data": {**data, "status": "failed"}}
        )

        found = await until_pairing(net, lambda p: p.joins and p.joins[0].interview == "failed")
        assert found.joins[0].failure == (
            "Failed to interview 'Front door', device has not successfully been paired"
        )


async def test_an_error_after_a_failed_interview_is_no_reason(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        data: dict[str, JsonValue] = {"ieee_address": DOOR.ieee_address, "friendly_name": "Door"}
        await net.z2m.publish("bridge/event", {"type": "device_joined", "data": data})
        await net.z2m.publish(
            "bridge/event", {"type": "device_interview", "data": {**data, "status": "started"}}
        )
        await net.z2m.publish(
            "bridge/event", {"type": "device_interview", "data": {**data, "status": "failed"}}
        )

        await net.z2m.log("Publish 'set' to 'Door' failed")

        await net.z2m.log(f"Publish 'get' to '{BULB.ieee_address}' failed")
        found = await until_pairing(net, lambda p: p.joins and p.joins[0].interview == "failed")
        assert found.joins[0].failure is None


async def test_a_device_that_leaves_keeps_its_join_with_when_it_left(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await joined(net, "door_sensor")
        net.clock.now = START + 90

        await net.z2m.leave(DOOR.ieee_address)

        found = await until_pairing(net, lambda p: p.joins[0].left_at is not None)
        assert (found.joins[0].left_at, found.joins[0].entity) == (START + 90, None)


async def test_joins_are_newest_first_and_a_device_that_joins_again_starts_over(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await joined(net, "door_sensor")
        net.clock.now = START + 10
        await joined(net, "remote")
        await net.z2m.leave(DOOR.ieee_address)
        net.clock.now = START + 20

        await net.z2m.join(DOOR)

        found = await until_pairing(
            net, lambda p: p.joins[0].ieee_address == DOOR.ieee_address and p.joins[0].supported
        )
        assert [j.ieee_address for j in found.joins] == [DOOR.ieee_address, REMOTE.ieee_address]
        assert (found.joins[0].joined_at, found.joins[0].left_at) == (START + 20, None)


async def test_an_interview_of_a_known_device_is_a_join_only_while_the_network_is_open(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.interview(BULB)
        await net.hub.call("zigbee", "zigbee.open_network", {"seconds": 60})
        await until_pairing(net, lambda p: p.open)
        assert (await pairing_of(net)).joins == []

        await net.z2m.interview(REMOTE)

        found = await until_pairing(net, lambda p: p.joins)
        assert [(j.ieee_address, j.interview) for j in found.joins] == [
            (REMOTE.ieee_address, "successful")
        ]


async def test_only_the_newest_joins_are_kept(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(pairing, "KEPT_JOINS", 1)
    async with network(tmp_path) as net:
        await net.add()
        await joined(net, "door_sensor")

        await joined(net, "remote")

        found = await pairing_of(net)
        assert [j.ieee_address for j in found.joins] == [REMOTE.ieee_address]


# -- a restart of Zigbee2MQTT --


async def test_the_status_names_the_coordinator_once_zigbee2mqtt_lists_it(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: net.hub.registry.state(f"zigbee.{BULB.ieee_address}") is not None)

        assert (await status_of(net)).coordinator == COORDINATOR


async def test_a_restart_ends_once_zigbee2mqtt_is_back_with_nothing_waiting(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.restart_required = True
        await net.z2m.publish_info()
        await until(lambda: net.device(BULB.ieee_address).restart_required)
        assert await status_of(net) == Status(
            online=True,
            problem=None,
            restart_required=True,
            restarting=False,
            coordinator=COORDINATOR,
        )

        await net.hub.call("zigbee", "zigbee.restart", confirmed=True)

        assert net.z2m.request("restart") == [{}]
        assert await status_of(net) == Status(
            online=True,
            problem=None,
            restart_required=False,
            restarting=False,
            coordinator=COORDINATOR,
        )
        assert (await net.hub.supervisor.health("zigbee")).level == "ok"


async def test_health_says_zigbee2mqtt_restarts_until_it_fails_to_come_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(status, "RESTART_TIMEOUT", 0.5)
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.comes_back = False

        async def restart() -> str:
            with pytest.raises(OperationTimeout) as failed:
                await net.hub.call("zigbee", "zigbee.restart", confirmed=True)
            return str(failed.value)

        async with asyncio.TaskGroup() as tasks:
            restarting = tasks.create_task(restart())
            health = await net.hub.until_health("zigbee", lambda h: h.level != "ok")
            assert health.problem == "Zigbee2MQTT restarts"
            assert (await status_of(net)).restarting
            with pytest.raises(OperationFailed, match="restarts already"):
                await net.hub.call("zigbee", "zigbee.restart", confirmed=True)

        assert restarting.result() == "Zigbee2MQTT did not come back within 0.5 s"

        assert net.z2m.request("restart") == [{}]
        assert await status_of(net) == Status(
            online=False,
            problem="Zigbee2MQTT is offline",
            restart_required=False,
            restarting=False,
            coordinator=COORDINATOR,
        )
        health = await net.hub.supervisor.health("zigbee")
        assert health.problem == "Zigbee2MQTT is offline"


async def test_a_restart_waits_for_zigbee2mqtt_to_go_down_and_its_bridge_to_start(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.z2m.silent.add("restart")

        async with asyncio.TaskGroup() as tasks:
            restarting = tasks.create_task(net.hub.call("zigbee", "zigbee.restart", confirmed=True))
            await until(lambda: net.z2m.request("restart"))
            await net.z2m.publish(
                "bridge/response/restart",
                {"transaction": net.z2m.requests[-1][1]["transaction"], "status": "ok", "data": {}},
            )
            await net.z2m.publish("bridge/state", {"state": "online"}, retain=True)
            await net.z2m.publish_info()
            await asyncio.sleep(0.05)
            assert not restarting.done()
            await net.z2m.publish("bridge/state", {"state": "offline"}, retain=True)
            await net.z2m.publish("bridge/state", {"state": "online"}, retain=True)
            await asyncio.sleep(0.05)
            assert not restarting.done()

            await net.z2m.publish_info()

            await restarting


async def test_a_restart_asks_a_person_first(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(ConfirmationRequired):
            await net.hub.call("zigbee", "zigbee.restart")
        assert net.z2m.request("restart") == []


def test_a_restart_is_no_automation_step() -> None:
    steps = [op for op, spec in PLUGIN.operations.items() if spec.meta.ui]

    assert "zigbee.restart" not in steps
    assert "zigbee.open_network" in steps


async def test_a_restart_is_refused_while_zigbee2mqtt_is_offline(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.go_offline("Failed to start zigbee-herdsman")
        await net.hub.until_health("zigbee", lambda h: h.level != "ok")

        with pytest.raises(OperationFailed, match="Zigbee2MQTT is not online"):
            await net.hub.call("zigbee", "zigbee.restart", confirmed=True)
        assert net.z2m.request("restart") == []
        assert (await status_of(net)).problem == (
            "Zigbee2MQTT is offline: Failed to start zigbee-herdsman"
        )
