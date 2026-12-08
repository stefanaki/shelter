import asyncio
import json
from pathlib import Path

import pytest
from shelter_core import ConfigError
from shelter_zigbee.bridge import BASE_TOPIC
from shelter_zigbee.status import Status
from simulator import JOINS_LATER, simulate, simulated
from z2m_double import COORDINATOR, FakeZ2m, MemoryBroker, fixture
from zigbee_home import Z2M_UNIT, network, until


async def test_a_connection_shows_the_simulated_devices(tmp_path: Path) -> None:
    async with network(tmp_path, play=False) as net:
        await net.hub.supervisor.add("zigbee", {"adapter_port": "/dev/null"})
        await net.hub.until_status("zigbee", "running")
        simulated = FakeZ2m()
        ports: list[tuple[str, int]] = []

        def make_broker(host: str, port: int) -> MemoryBroker:
            ports.append((host, port))
            return net.broker

        async with asyncio.TaskGroup() as tasks:
            playing = tasks.create_task(simulate(net.unit(Z2M_UNIT).env, make_broker, simulated))
            await net.until_devices(simulated)
            playing.cancel()

        assert ports == [("127.0.0.1", 1884)]
        login = net.broker.logins[-1]
        assert login.client_id == "zigbee2mqtt"
        assert login.password == net.unit(Z2M_UNIT).env["ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD"]


async def test_a_simulated_device_joins_once_the_network_opens(tmp_path: Path) -> None:
    later = fixture(JOINS_LATER)
    async with network(tmp_path, play=False) as net:
        await net.hub.supervisor.add("zigbee", {"adapter_port": "/dev/null"})
        await net.hub.until_status("zigbee", "running")
        simulated_z2m = simulated(join_after=0.0)

        async with asyncio.TaskGroup() as tasks:
            playing = tasks.create_task(
                simulate(net.unit(Z2M_UNIT).env, lambda host, port: net.broker, simulated_z2m)
            )
            await net.until_devices(simulated_z2m)
            assert not net.known(later.ieee_address)

            await net.hub.call("zigbee", "zigbee.open_network", {"seconds": 60})

            await until(lambda: net.known(later.ieee_address))
            await until(lambda: net.device(later.ieee_address).info.interview_state == "SUCCESSFUL")
            playing.cancel()


async def test_a_change_of_a_devices_throttle_waits_for_a_restart(tmp_path: Path) -> None:
    bulb = fixture("colour_bulb")
    async with network(tmp_path) as net:
        await net.add()
        async with net.broker.session(
            client_id="frontend", username="", password="", topics=f"{BASE_TOPIC}/#"
        ) as frontend:
            options = {"id": bulb.ieee_address, "options": {"color_sync": False}}
            await frontend.publish(
                f"{BASE_TOPIC}/bridge/request/device/options", json.dumps(options).encode()
            )
            await until(lambda: net.z2m.request("device/options"))
            assert not net.z2m.restart_required

            options = {"id": bulb.ieee_address, "options": {"throttle": 10}}
            await frontend.publish(
                f"{BASE_TOPIC}/bridge/request/device/options", json.dumps(options).encode()
            )

            await until(lambda: net.device(bulb.ieee_address).restart_required)


async def test_a_simulated_zigbee2mqtt_waits_for_a_restart_until_it_restarts(
    tmp_path: Path,
) -> None:
    async with network(tmp_path, play=False) as net:
        await net.hub.supervisor.add("zigbee", {"adapter_port": "/dev/null"})
        await net.hub.until_status("zigbee", "running")
        simulated_z2m = simulated()

        async with asyncio.TaskGroup() as tasks:
            playing = tasks.create_task(
                simulate(net.unit(Z2M_UNIT).env, lambda host, port: net.broker, simulated_z2m)
            )
            await net.until_devices(simulated_z2m)
            await until(lambda: net.device(fixture("colour_bulb").ieee_address).restart_required)

            await net.hub.call("zigbee", "zigbee.restart", confirmed=True)

            found = await net.hub.call("zigbee", "zigbee.status")
            assert found == Status(
                online=True,
                problem=None,
                restart_required=False,
                restarting=False,
                coordinator=COORDINATOR,
            )
            playing.cancel()


async def test_the_simulator_needs_a_connections_environment() -> None:
    with pytest.raises(ConfigError, match="ZIGBEE2MQTT_CONFIG_MQTT_SERVER is not set"):
        await simulate({}, lambda host, port: MemoryBroker(), FakeZ2m())
