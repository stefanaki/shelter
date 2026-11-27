"""The LAN the tapo tests run on: a double of python-kasa (`Discover` and the devices it
finds), the plugin made in a real hub, and the steps the tests share."""

import asyncio
import dataclasses
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from kasa import AuthenticationError, Credentials, DeviceType, Module
from kasa.discover import DiscoveredRaw
from kasa.interfaces.light import HSV, ColorTempRange
from kasa.interfaces.light import LightState as KasaLightState
from pydantic import JsonValue
from shelter.hub import Hub
from shelter.supervisor import ConnectionInfo
from shelter_core import (
    Caller,
    ConnectionHost,
    Plugin,
)
from shelter_tapo import PLUGIN
from shelter_tapo.connection import Tapo
from shelter_tapo.kasa_plug import POWER_POINTS
from shelter_tapo.settings import TapoSettings

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
ACCOUNT: dict[str, JsonValue] = {"username": "me@example.com", "password": "pw"}
OTHER: dict[str, JsonValue] = {"username": "other@example.com", "password": "pw"}
EFFECT_OFF = "Off"


type Request = tuple[str, dict[str, object]]


@dataclass
class Lamp:
    """A device on the LAN and its state, which outlives each kasa `Device` made for it.
    `account`: the Tapo account it logs in with; None is any. `answers`: False when it
    answers a broadcast but no request. `hangs`: its login never ends."""

    model: str
    mac: str
    host: str
    alias: str
    effects: tuple[str, ...] = ()
    temp_range: tuple[int, int] | None = (2500, 6500)
    brightness_range: tuple[int, int] = (0, 100)
    # The colour presets, as python-kasa reads them: (hue, saturation, color_temp).
    presets: tuple[tuple[int | None, int | None, int | None], ...] = ()
    colors: bool = True
    light: bool = True
    device_type: DeviceType = DeviceType.Bulb
    on: bool = False
    brightness: int = 60
    hue: int = 0
    saturation: int = 0
    color_temp: int = 2700  # 0 in color mode
    effect: str | None = None
    reachable: bool = True
    answers: bool = True
    hangs: bool = False
    # While set and not yet set free, a change waits for it.
    gate: asyncio.Event | None = None
    account: str | None = None
    requests: list[Request] = field(default_factory=list[Request])
    disconnects: int = 0

    def changes(self) -> list[Request]:
        """Every request but the reads."""
        return [r for r in self.requests if r[0] != "update" and not r[0].startswith("get_")]


class FakeLightModule:
    """kasa's `Light` interface."""

    def __init__(self, device: "FakeDevice") -> None:
        self._device = device
        self._lamp = device.lamp

    def has_feature(self, name: str) -> bool:
        return name == "brightness" or (name == "hsv" and self._lamp.colors)

    def get_feature(self, name: str) -> "FakeFeature | None":
        if name != "brightness":
            return None
        return FakeFeature(*self._lamp.brightness_range)

    @property
    def brightness(self) -> int:
        return self._lamp.brightness

    @property
    def hsv(self) -> HSV:
        return HSV(self._lamp.hue, self._lamp.saturation, self._lamp.brightness)

    @property
    def color_temp(self) -> int:
        return self._lamp.color_temp

    async def set_state(self, state: KasaLightState) -> None:
        if self._lamp.gate is not None:
            await self._lamp.gate.wait()
        given = {k: v for k, v in dataclasses.asdict(state).items() if v is not None}
        self._device.request("set_state", **given)
        lamp = self._lamp
        lamp.on = state.light_on is not False
        lamp.brightness = lamp.brightness if state.brightness is None else state.brightness
        lamp.hue = lamp.hue if state.hue is None else state.hue
        lamp.saturation = lamp.saturation if state.saturation is None else state.saturation
        lamp.color_temp = lamp.color_temp if state.color_temp is None else state.color_temp


class FakeLightEffect:
    def __init__(self, device: "FakeDevice") -> None:
        self._device = device
        self._lamp = device.lamp

    @property
    def effect_list(self) -> list[str]:
        return [EFFECT_OFF, *self._lamp.effects]

    @property
    def effect(self) -> str:
        return self._lamp.effect or EFFECT_OFF

    async def set_effect(self, effect: str, *, brightness: int | None = None) -> None:
        self._device.request("set_effect", effect=effect, brightness=brightness)
        self._lamp.effect = None if effect == EFFECT_OFF else effect
        if brightness is not None:
            self._lamp.brightness = brightness


@dataclass(frozen=True, slots=True)
class FakeFeature:
    minimum_value: int
    maximum_value: int


@dataclass(frozen=True, slots=True)
class FakeLightPreset:
    preset_states_list: tuple[KasaLightState, ...]


@dataclass(frozen=True, slots=True)
class FakeColorTemperature:
    valid_temperature_range: ColorTempRange


ATHENS = ZoneInfo("Europe/Athens")


@dataclass
class Socket(Lamp):
    """A plug: its meter and its settings besides the switch. `offered`: the firmware that
    TP-Link offers it; `checked`: it has asked for it."""

    light: bool = False
    device_type: DeviceType = DeviceType.Plug
    on: bool = True
    on_since: datetime = datetime(2026, 11, 27, 21, 35, tzinfo=UTC)
    power: float = 181.7
    voltage: float = 239.2
    current: float = 0.905
    energy_today: float = 0.5
    energy_month: float = 12.0
    overloaded: bool = False
    led: bool = True
    auto_off: bool = False
    auto_off_minutes: int = 120
    protection: int = 0
    max_power: int = 4025
    auto_update: bool = False
    firmware: str = "1.4.0"
    offered: str = "1.4.0"
    checked: bool = False
    cloud: bool = True
    clock: datetime = datetime(2026, 11, 28, 12, 2, tzinfo=ATHENS)
    # The history the plug keeps: watts by the start of each 5 minutes and of each hour,
    # Wh by day and by (year, month).
    every_5_minutes: dict[int, int] = field(default_factory=dict[int, int])
    every_hour: dict[int, int] = field(default_factory=dict[int, int])
    days: dict[date, int] = field(default_factory=dict[date, int])
    months: dict[tuple[int, int], int] = field(default_factory=dict[tuple[int, int], int])
    default_states: dict[str, object] = field(
        default_factory=lambda: {"type": "custom", "state": {"on": True}}
    )


class FakeEnergy:
    def __init__(self, socket: Socket) -> None:
        self._socket = socket

    @property
    def current_consumption(self) -> float:
        return self._socket.power

    @property
    def voltage(self) -> float:
        return self._socket.voltage

    @property
    def current(self) -> float:
        return self._socket.current

    @property
    def consumption_today(self) -> float:
        return self._socket.energy_today

    @property
    def consumption_this_month(self) -> float:
        return self._socket.energy_month


class FakeLed:
    def __init__(self, device: "FakeDevice", socket: Socket) -> None:
        self._device = device
        self._socket = socket

    @property
    def led(self) -> bool:
        return self._socket.led

    async def set_led(self, enable: bool) -> None:
        self._device.request("set_led", enable=enable)
        self._socket.led = enable


class FakeAutoOff:
    def __init__(self, device: "FakeDevice", socket: Socket) -> None:
        self._device = device
        self._socket = socket

    @property
    def enabled(self) -> bool:
        return self._socket.auto_off

    @property
    def delay(self) -> int:
        return self._socket.auto_off_minutes

    @property
    def auto_off_at(self) -> datetime | None:
        return None

    async def set_enabled(self, enable: bool) -> None:
        self._device.request("set_auto_off", enable=enable)
        self._socket.auto_off = enable

    async def set_delay(self, delay: int) -> None:
        self._device.request("set_auto_off_delay", delay=delay)
        self._socket.auto_off_minutes = delay


class FakeProtection:
    def __init__(self, device: "FakeDevice", socket: Socket) -> None:
        self._device = device
        self._socket = socket

    @property
    def overloaded(self) -> bool:
        return self._socket.overloaded

    @property
    def enabled(self) -> bool:
        return self._socket.protection > 0

    @property
    def protection_threshold(self) -> int:
        return self._socket.protection

    async def set_enabled(self, enabled: bool, *, threshold: int | None = None) -> None:
        self._device.request("set_protection", enabled=enabled, threshold=threshold)
        self._socket.protection = (threshold or self._socket.max_power // 2) if enabled else 0


class FakeFirmware:
    def __init__(self, device: "FakeDevice", socket: Socket) -> None:
        self._device = device
        self._socket = socket

    @property
    def current_firmware(self) -> str:
        return self._socket.firmware

    @property
    def latest_firmware(self) -> str | None:
        return self._socket.offered if self._socket.checked else None

    @property
    def update_available(self) -> bool | None:
        socket = self._socket
        return socket.offered != socket.firmware if socket.checked else None

    @property
    def auto_update_enabled(self) -> bool:
        return self._socket.auto_update

    async def check_latest_firmware(self) -> object | None:
        self._device.request("get_latest_fw")
        if not self._socket.cloud:
            return None
        self._socket.checked = True
        return object()

    async def update(self) -> None:
        self._device.request("fw_download")
        self._socket.firmware = self._socket.offered

    async def set_auto_update_enabled(self, enabled: bool) -> None:
        self._device.request("set_auto_update", enabled=enabled)
        self._socket.auto_update = enabled


class FakeProtocol:
    """The plug's history requests, as the P110 answers them: at most 144 points from the
    start, and a refusal of a window shorter than one point. Energy timestamps are the
    plug's wall clock written as UTC."""

    def __init__(self, device: "FakeDevice", socket: Socket) -> None:
        self._device = device
        self._socket = socket

    async def query(self, request: dict[str, dict[str, int]]) -> dict[str, object]:
        ((method, params),) = request.items()
        self._device.request(method, **params)
        start, end, minutes = (
            params["start_timestamp"],
            params["end_timestamp"],
            params["interval"],
        )
        if method == "get_power_data":
            step = minutes * 60
            if end - start < step:
                raise RuntimeError("INTERNAL_UNKNOWN_ERROR(-100000)")
            known = self._socket.every_5_minutes if minutes == 5 else self._socket.every_hour
            count = min(POWER_POINTS, -(-(end - start) // step))
            data = [known.get(start + i * step, -1) for i in range(count)]
        else:
            first = datetime.fromtimestamp(start, UTC).date()
            if minutes == 1440:
                length = (_next_quarter(first) - first).days
                days = (first + timedelta(days=i) for i in range(length))
                data = [self._socket.days.get(day, 0) for day in days]
            else:
                data = [self._socket.months.get((first.year, m), 0) for m in range(1, 13)]
        return {method: {"data": data, "start_timestamp": start, "interval": minutes}}


def _next_quarter(first: date) -> date:
    month = first.month + 3
    return date(first.year + (month > 12), (month - 1) % 12 + 1, 1)


@dataclass(frozen=True, slots=True)
class FakeCloud:
    is_connected: bool


@dataclass(frozen=True, slots=True)
class FakeThreshold:
    minimum_value: int
    maximum_value: int


class FakeDevice:
    """kasa's `Device`, as discovery returns it: one per discovery of a lamp. It talks to
    the address the lamp had then."""

    def __init__(self, lamp: Lamp, credentials: Credentials | None) -> None:
        self.lamp = lamp
        self.host = lamp.host
        self._credentials = credentials
        self.modules: dict[object, object] = {}
        if lamp.light:
            self.modules[Module.Light] = FakeLightModule(self)
        if lamp.effects:
            self.modules[Module.LightEffect] = FakeLightEffect(self)
        if lamp.temp_range:
            self.modules[Module.ColorTemperature] = FakeColorTemperature(
                ColorTempRange(*lamp.temp_range)
            )
        if lamp.presets:
            self.modules[Module.LightPreset] = FakeLightPreset(
                tuple(
                    KasaLightState(brightness=50, hue=h, saturation=s, color_temp=t)
                    for h, s, t in lamp.presets
                )
            )
        self.features: dict[str, FakeThreshold] = {}
        if isinstance(lamp, Socket):
            self.modules[Module.Energy] = FakeEnergy(lamp)
            self.modules[Module.Led] = FakeLed(self, lamp)
            self.modules[Module.AutoOff] = FakeAutoOff(self, lamp)
            self.modules[Module.PowerProtection] = FakeProtection(self, lamp)
            self.modules[Module.Firmware] = FakeFirmware(self, lamp)
            self.modules[Module.Cloud] = FakeCloud(lamp.cloud)
            self.features["power_protection_threshold"] = FakeThreshold(0, lamp.max_power)
            self.protocol = FakeProtocol(self, lamp)

    def request(self, name: str, **args: object) -> None:
        lamp = self.lamp
        if not (lamp.reachable and lamp.answers) or lamp.host != self.host:
            raise ConnectionError(f"{self.host} is unreachable")
        lamp.requests.append((name, args))

    @property
    def model(self) -> str:
        return self.lamp.model

    @property
    def mac(self) -> str:
        return self.lamp.mac

    @property
    def alias(self) -> str:
        return self.lamp.alias

    @property
    def device_type(self) -> DeviceType:
        return self.lamp.device_type

    @property
    def is_on(self) -> bool:
        return self.lamp.on

    async def update(self) -> None:
        username = self._credentials.username if self._credentials else None
        self.request("update")
        if self.lamp.hangs:
            await asyncio.Event().wait()
        if self.lamp.account not in (None, username):
            raise AuthenticationError("login refused")

    async def turn_off(self) -> None:
        self.request("turn_off")
        self.lamp.on = False

    async def turn_on(self) -> None:
        self.request("turn_on")
        self.lamp.on = True

    async def reboot(self) -> None:
        self.request("reboot")

    @property
    def on_since(self) -> datetime | None:
        return self.lamp.on_since if isinstance(self.lamp, Socket) else None

    @property
    def time(self) -> datetime:
        lamp = self.lamp
        return lamp.clock if isinstance(lamp, Socket) else datetime.now(UTC)

    @property
    def rssi(self) -> int:
        return -32

    @property
    def sys_info(self) -> dict[str, object]:
        lamp = self.lamp
        if not isinstance(lamp, Socket):
            return {}
        return {"signal_level": 3, "default_states": lamp.default_states}

    async def disconnect(self) -> None:
        self.lamp.disconnects += 1


class Home:
    """The LAN: an L530 bulb and an L900 strip; `plug`, a P110, joins it when a test adds it
    to `lamps`. `missed`: hosts broadcast discovery misses. `connections`: every Tapo
    connection made, to run its jobs. `job_seconds`: when set, the interval of every
    connection's jobs."""

    def __init__(self) -> None:
        self.bulb = Lamp("L530", "00:00:00:00:00:01", "192.0.2.10", "Bulb", ("Party", "Relax"))
        self.strip = Lamp(
            "L900",
            "00:00:00:00:00:02",
            "192.0.2.11",
            "Strip",
            ("Aurora", "Sunset"),
            temp_range=(2500, 9000),
        )
        self.plug = Socket("P110", "00:00:00:00:00:03", "192.0.2.12", "Machines")
        self.lamps: list[Lamp] = [self.bulb, self.strip]
        self.missed: set[str] = set()
        self.connections: list[Tapo] = []
        self.job_seconds: float | None = None

    async def discover(
        self,
        *,
        credentials: Credentials | None = None,
        on_discovered_raw: Callable[[DiscoveredRaw], None] | None = None,
        **_: object,
    ) -> dict[str, FakeDevice]:
        found = [lamp for lamp in self.lamps if lamp.reachable and lamp.host not in self.missed]
        if on_discovered_raw is not None:
            for lamp in found:
                on_discovered_raw(_answer(lamp))
        return {lamp.host: FakeDevice(lamp, credentials) for lamp in found}

    async def discover_single(
        self, host: str, *, credentials: Credentials | None = None, **_: object
    ) -> FakeDevice:
        for lamp in self.lamps:
            if lamp.host == host and lamp.reachable:
                return FakeDevice(lamp, credentials)
        raise TimeoutError(f"no answer from {host}")

    def connection(self, connection: str = "tapo") -> Tapo:
        return next(c for c in reversed(self.connections) if c.id == connection)

    def logins(self) -> list[int]:
        return [sum(1 for name, _ in lamp.requests if name == "update") for lamp in self.lamps]


def recording(home: Home) -> Plugin:
    """The plugin, with each connection made kept in `home`."""

    class Recorded(Tapo):
        def __init__(self, host: ConnectionHost[TapoSettings]) -> None:
            super().__init__(host)
            home.connections.append(self)

        def every(
            self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
        ) -> None:
            super().every(home.job_seconds or seconds, job, now=now)

    return dataclasses.replace(PLUGIN, connection=Recorded)


def _answer(lamp: Lamp) -> DiscoveredRaw:
    """A device's answer to a broadcast, before any login."""
    kind = "SMART.TAPOPLUG" if lamp.device_type is DeviceType.Plug else "SMART.TAPOBULB"
    result = {
        "device_type": kind,
        "device_model": f"{lamp.model}(EU)",
        "mac": lamp.mac.replace(":", "-"),
        "ip": lamp.host,
    }
    return {
        "discovery_response": {"result": result, "error_code": 0},
        "meta": {"ip": lamp.host, "port": 20002},
    }


async def until(done: Callable[[], object]) -> None:
    async with asyncio.timeout(WAIT):
        while not done():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def settled(hub: Hub, connection: str = "tapo") -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.supervisor.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def started(hub: Hub, settings: Mapping[str, JsonValue] = ACCOUNT) -> str:
    connection = await hub.supervisor.add("tapo", settings)
    assert (await settled(hub, connection)).status == "running"
    return connection


async def failed(hub: Hub, settings: Mapping[str, JsonValue] = ACCOUNT) -> str:
    """The problem of a connection with these settings, which fails its start."""
    info = await settled(hub, await hub.supervisor.add("tapo", settings))
    assert info.status == "error"
    assert info.problem is not None
    return info.problem


async def restarted(hub: Hub, change: Callable[[], None]) -> None:
    """Stop the connection, `change` the LAN, start it again."""
    await hub.supervisor.set_enabled("tapo", False)
    change()
    await hub.supervisor.set_enabled("tapo", True)
    assert (await settled(hub)).status == "running"


def status(hub: Hub, entity_id: str) -> str:
    state = hub.registry.state(entity_id)
    assert state is not None
    return state.status


def name(hub: Hub, entity_id: str) -> str:
    info = hub.registry.info(entity_id)
    assert info is not None
    return info.name


async def call(
    hub: Hub, entity_id: str, op: str, caller: Caller = OWNER, **args: JsonValue
) -> None:
    await hub.supervisor.operations.call(entity_id, op, args, caller)


async def until_health(hub: Hub, level: str) -> None:
    async with asyncio.timeout(WAIT):
        # Health has no change event to wait on.
        while (await hub.supervisor.health("tapo")).level != level:  # noqa: ASYNC110
            await asyncio.sleep(0.01)
