import asyncio
import logging
import os
from collections.abc import Callable, Mapping
from urllib.parse import urlsplit

from shelter_core import ConfigError, ConnectionUnavailable, describe_error
from shelter_zigbee.mqtt import AiomqttBroker, Broker
from z2m_double import FakeZ2m, fixtures

RETRY_SECONDS = 1.0
LOG = logging.getLogger("z2m-simulator")
# A battery device that a person pairs by hand, kept out of the network until it opens.
JOINS_LATER = "door_sensor"

type MakeBroker = Callable[[str, int], Broker]


async def simulate(env: Mapping[str, str], make_broker: MakeBroker, z2m: FakeZ2m) -> None:
    server = urlsplit(_required(env, "ZIGBEE2MQTT_CONFIG_MQTT_SERVER"))
    if server.hostname is None or server.port is None:
        raise ConfigError(f"no host and port in {server.geturl()}")
    broker = make_broker(server.hostname, server.port)
    username = _required(env, "ZIGBEE2MQTT_CONFIG_MQTT_USER")
    password = _required(env, "ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD")
    # Mosquitto starts beside it and may not listen yet.
    while True:
        try:
            await z2m.run(broker, username, password)
        except ConnectionUnavailable as err:
            LOG.warning("%s; again in %g s", describe_error(err), RETRY_SECONDS)
        await asyncio.sleep(RETRY_SECONDS)


def simulated(join_after: float = 3.0) -> FakeZ2m:
    """The recorded devices, `JOINS_LATER` joining `join_after` seconds after the network
    opens. A change waits for a restart, as after a device's throttle was changed in
    Zigbee2MQTT's own frontend."""
    devices = fixtures()
    later = [device for device in devices if device.name == JOINS_LATER]
    return FakeZ2m(
        devices=[device for device in devices if device not in later],
        joining=later,
        join_after=join_after,
        restart_required=True,
    )


def _required(env: Mapping[str, str], name: str) -> str:
    value = env.get(name)
    if not value:
        raise ConfigError(f"{name} is not set: run the simulator as a Zigbee connection's program")
    return value


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(simulate(os.environ, AiomqttBroker, simulated()))
