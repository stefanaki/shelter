import asyncio
import dataclasses
from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

from fake_systemd import FakeSystemd, Unit
from pydantic import JsonValue
from shelter.processes import SystemdRunner
from shelter_core import ConnectionHost, Plugin
from shelter_zigbee import PLUGIN
from shelter_zigbee.connection import Zigbee
from shelter_zigbee.entities.device_state import DeviceState
from shelter_zigbee.settings import ZigbeeSettings
from supervision import SupervisedHub, supervising
from z2m_double import FakeZ2m, MemoryBroker, payloads

HUB_KEY = "0123abcd"
WAIT = 2.0
PORT = "/dev/serial/by-id/usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2-if00"
SETTINGS: dict[str, JsonValue] = {"adapter_port": PORT}
PROGRAMS = {
    "mosquitto": "/usr/sbin/mosquitto",
    "zigbee2mqtt": "/usr/bin/zigbee2mqtt",
    "node": "/usr/bin/node",
}
START = 1_800_000_000.0
MQTT_UNIT = "shelter-zigbee-mqtt.service"
Z2M_UNIT = "shelter-zigbee-z2m.service"


@dataclass
class Clock:
    """The connection's time, which a test moves on. A timer sleeps until `move_to` reaches
    its time, and never wakes on its own."""

    now: float = START
    _sleepers: list[tuple[float, asyncio.Future[None]]] = field(
        default_factory=list[tuple[float, asyncio.Future[None]]]
    )

    @property
    def sleeping(self) -> list[float]:
        """When each sleeping timer wakes, soonest first."""
        return sorted(when for when, _ in self._sleepers)

    async def sleep_until(self, when: float) -> None:
        if when <= self.now:
            return
        sleeper = (when, asyncio.get_running_loop().create_future())
        self._sleepers.append(sleeper)
        try:
            await sleeper[1]
        finally:
            self._sleepers.remove(sleeper)

    def move_to(self, now: float) -> None:
        self.now = now
        for when, woken in self._sleepers:
            if when <= now and not woken.done():
                woken.set_result(None)


def zigbee_on(broker: MemoryBroker, programs: Mapping[str, str], clock: Clock) -> Plugin:
    """The plugin, with `broker` in place of its Mosquitto, `programs` as those installed and
    `clock` as its time, which its timers follow."""

    class OnBroker(Zigbee):
        def __init__(self, host: ConnectionHost[ZigbeeSettings]) -> None:
            super().__init__(host, broker, programs.get)

        def now(self) -> float:
            return clock.now

        async def sleep_until(self, when: float) -> None:
            await clock.sleep_until(when)

    return dataclasses.replace(PLUGIN, connection=OnBroker)


@dataclass(frozen=True, slots=True)
class Network:
    hub: SupervisedHub
    broker: MemoryBroker
    z2m: FakeZ2m
    systemd: FakeSystemd
    clock: Clock
    tmp_path: Path

    @property
    def zigbee(self) -> Zigbee:
        return self.hub.running("zigbee", Zigbee)

    def unit(self, name: str) -> Unit:
        return self.systemd.units[name]

    def device(self, ieee_address: str) -> DeviceState:
        state = self.hub.registry.state(f"zigbee.{ieee_address}")
        assert state is not None, f"no device {ieee_address}"
        assert isinstance(state.value, DeviceState)
        return state.value

    async def add(self, settings: Mapping[str, JsonValue] = SETTINGS) -> None:
        """Add the connection and wait for every recorded device."""
        await self.hub.supervisor.add("zigbee", dict(settings))
        await self.hub.until_status("zigbee", "running")
        await self.until_devices(self.z2m)

    async def until_devices(self, z2m: FakeZ2m) -> None:
        await until(lambda: all(self.known(d.ieee_address) for d in z2m.devices))

    def known(self, ieee_address: str) -> bool:
        return self.hub.registry.state(f"zigbee.{ieee_address}") is not None


def state_of[S](net: Network, entity_id: str, kind: type[S]) -> S:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, kind), entity_id
    return state.value


def entity_of[T](net: Network, entity_id: str, kind: type[T]) -> T:
    found = net.hub.registry.entity(entity_id)
    assert isinstance(found, kind), entity_id
    return found


async def sent(net: Network, name: str) -> list[dict[str, JsonValue]]:
    """What was set on the device `name`, once something was."""
    await until(lambda: payloads(net.z2m.sets, name))
    return [dict(payload) for payload in payloads(net.z2m.sets, name)]


async def until(done: Callable[[], object]) -> None:
    async with asyncio.timeout(WAIT):
        while not done():  # noqa: ASYNC110
            await asyncio.sleep(0.005)


@asynccontextmanager
async def network(
    tmp_path: Path, *, programs: Mapping[str, str] = PROGRAMS, play: bool = True
) -> AsyncGenerator[Network]:
    """`play`: the fake Zigbee2MQTT plays on the broker; else nothing does."""
    broker = MemoryBroker()
    clock = Clock()
    z2m = FakeZ2m(now=lambda: clock.now)
    systemd = FakeSystemd()
    runner = SystemdRunner(systemd, hub=HUB_KEY)
    async with (
        supervising(tmp_path, [zigbee_on(broker, programs, clock)], runner=runner) as hub,
        asyncio.TaskGroup() as tasks,
    ):
        playing = tasks.create_task(z2m.run(broker)) if play else None
        if playing is not None:
            await z2m.ready()
        try:
            yield Network(hub, broker, z2m, systemd, clock, tmp_path)
        finally:
            if playing is not None:
                playing.cancel()
