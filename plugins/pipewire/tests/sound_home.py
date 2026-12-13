import asyncio
import dataclasses
import json
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from dataclasses import dataclass, field

from pydantic import JsonValue
from shelter.hub import Hub
from shelter.supervisor import ConnectionInfo
from shelter_core import (
    Caller,
    ConnectionHost,
    OperationFailed,
    Plugin,
)
from shelter_media.audio import AudioOutputState
from shelter_pipewire import PLUGIN
from shelter_pipewire.connection import PipeWire
from shelter_pipewire.settings import PipewireSettings
from shelter_pipewire.sources import suggestions
from shelter_pipewire.system import PactlSystem

# -- the machine: a USB sound card's speaker output, and three paired Bluetooth devices --
# In range but not known yet: a new headset in pairing mode and a smart plug.
WIRED_SPEAKERS = "alsa_output.usb-Generic_USB_Audio-00.HiFi__Speaker__sink"
SPEAKERS_BT = "00:00:00:00:00:01"
HEADSET_BT = "00:00:00:00:00:02"
BUDS_BT = "00:00:00:00:00:03"
NEW_BT = "00:00:00:00:00:04"
PLUG_BT = "00:00:00:00:00:05"
CALL_PROFILE = "headset-head-unit"
ANSI_NEW, ANSI_CHG = "[\x1b[0;92mNEW\x1b[0m]", "[\x1b[0;93mCHG\x1b[0m]"


@dataclass
class Device:
    name: str | None  # None: BlueZ names it by its address
    connected: bool = False
    reachable: bool = True  # switched on and in range
    volume: int = 50
    muted: bool = False
    profile: str = CALL_PROFILE  # what WirePlumber restored
    sink_after: int = 0  # sink listings before its sink shows, once connected
    listed: int = 0
    icon: str | None = "audio-headset"
    paired: bool = True
    trusted: bool = True
    pairable: bool = True  # in pairing mode
    rssi: int = -60
    removable: bool = True
    answers_info: bool = True  # False: bluetoothd hangs, so `info` times out


@dataclass
class Wired:
    description: str
    volume: int = 64
    muted: bool = False


def bt_sink(address: str) -> str:
    return f"bluez_output.{address.replace(':', '_')}.1"


@dataclass
class Machine:
    """`commands`: every command run. `up`: pactl answers. `streams`: playing stream
    index -> its sink."""

    wired: dict[str, Wired] = field(
        default_factory=lambda: {WIRED_SPEAKERS: Wired("USB Audio Speakers")}
    )
    devices: dict[str, Device] = field(
        default_factory=lambda: {
            SPEAKERS_BT: Device("EDIFIER R1700BT"),
            HEADSET_BT: Device("EDIFIER WH700NB Pro"),
            BUDS_BT: Device("REDMI Buds 8 Lite"),
        }
    )
    nearby: dict[str, Device] = field(
        default_factory=lambda: {
            NEW_BT: Device(
                "Sony WH-1000XM5", icon="audio-headphones", paired=False, trusted=False, rssi=-48
            ),
            PLUG_BT: Device("TUYA_", icon=None, paired=False, trusted=False, rssi=-70),
        }
    )
    # Set: a scan waits on it after the first device it finds.
    scan_pause: asyncio.Event | None = None
    # A scan that never ends, as bluetoothctl stuck on BlueZ.
    scan_hangs: bool = False
    # Null sinks by name: their module's index and description.
    null_sinks: dict[str, tuple[int, str]] = field(default_factory=dict[str, tuple[int, str]])
    next_module: int = 536870913
    default: str = WIRED_SPEAKERS
    streams: dict[int, str] = field(default_factory=lambda: {7: WIRED_SPEAKERS})
    up: bool = True
    commands: list[tuple[str, ...]] = field(default_factory=list[tuple[str, ...]])
    events: asyncio.Queue[str] = field(default_factory=asyncio.Queue[str])

    def changed(self, kind: str = "sink") -> None:
        self.events.put_nowait(f"Event 'change' on {kind} #1\n")

    def changes(self) -> list[tuple[str, ...]]:
        """The commands that change something."""
        reads = {"list", "get-default-sink", "info", "devices"}
        return [c for c in self.commands if not reads & set(c)]

    # -- the seam --

    async def run(self, argv: Sequence[str], limit: float = 10.0) -> str:
        argv = tuple(argv)
        self.commands.append(argv)
        match argv:
            case ("pactl", *rest):
                if not self.up:
                    raise OperationFailed("pactl failed: Connection failure: Connection refused")
                return self._pactl(rest)
            case ("bluetoothctl", "devices"):
                return "".join(
                    f"Device {a} {d.name or a.replace(':', '-')}\n" for a, d in self.devices.items()
                )
            case ("bluetoothctl", "--agent", "NoInputNoOutput", "pair", address):
                return await self._bluetoothctl("pair", address)
            case ("bluetoothctl", command, address):
                return await self._bluetoothctl(command, address)
            case _:
                raise OperationFailed(f"{argv[0]} is not installed")

    async def follow(self, argv: Sequence[str]) -> AsyncGenerator[str]:
        argv = tuple(argv)
        match argv:
            case ("pactl", "subscribe"):
                while self.up:
                    yield await self.events.get()
            case ("bluetoothctl", "--timeout", _, "scan", "on"):
                self.commands.append(argv)
                async for line in self._scan():
                    yield line
            case _:
                raise AssertionError(argv)

    async def _scan(self) -> AsyncGenerator[str]:
        yield "SetDiscoveryFilter success\n"
        yield "Discovery started\n"
        if self.scan_hangs:
            await asyncio.Event().wait()
        yield f"{ANSI_CHG} Device {HEADSET_BT} RSSI: 0xffffffc4 (-60)\n"
        for n, (address, d) in enumerate(list(self.nearby.items())):
            self.devices[address] = self.nearby.pop(address)  # BlueZ knows it now
            yield f"{ANSI_NEW} Device {address} {d.name or address.replace(':', '-')}\n"
            yield f"{ANSI_CHG} Device {address} RSSI: 0x{d.rssi & 0xFFFFFFFF:08x} ({d.rssi})\n"
            yield f"{ANSI_CHG} Device {address} ManufacturerData.Value:\n"
            yield "  01 00 00 00 00 00 00 00 00 00 00 00 00 80 00 00  ................\n"
            if n == 0 and self.scan_pause is not None:
                await self.scan_pause.wait()

    # -- pactl --

    def _sinks(self) -> list[dict[str, object]]:
        out: list[dict[str, object]] = [
            _sink_json(name, w.description, w.volume, w.muted, {}) for name, w in self.wired.items()
        ]
        out += [_sink_json(name, d, 100, False, {}) for name, (_, d) in self.null_sinks.items()]
        for address, d in self.devices.items():
            if not d.connected:
                continue
            d.listed += 1
            if d.listed > d.sink_after:
                props = {"api.bluez5.address": address}
                out.append(
                    _sink_json(bt_sink(address), d.name or address, d.volume, d.muted, props)
                )
        return out

    def _sink_names(self) -> set[str]:
        names = set(self.wired) | set(self.null_sinks)
        return names | {bt_sink(a) for a, d in self.devices.items() if d.connected}

    def _pactl(self, args: list[str]) -> str:
        match args:
            case ["-f", "json", "list", "sinks"]:
                return json.dumps(self._sinks())
            case ["-f", "json", "list", "sink-inputs"]:
                return json.dumps([{"index": i, "sink": s} for i, s in self.streams.items()])
            case ["-f", "json", "list", "cards"]:
                return json.dumps(
                    [
                        {
                            "name": f"bluez_card.{a.replace(':', '_')}",
                            "properties": {"api.bluez5.address": a},
                            "active_profile": d.profile,
                            "profiles": {
                                "off": {"available": True},
                                CALL_PROFILE: {"available": True},
                                "a2dp-sink-sbc": {"available": True},
                                "a2dp-sink": {"available": True},
                            },
                        }
                        for a, d in self.devices.items()
                        if d.connected
                    ]
                )
            case ["get-default-sink"]:
                return self.default + "\n"
            case ["list", "modules", "short"]:
                properties = "sink_properties='device.description=\"{}\"'"
                return "".join(
                    f"{i}\tmodule-null-sink\tsink_name={name} {properties.format(d)}\t\n"
                    for name, (i, d) in self.null_sinks.items()
                )
            case ["load-module", "module-null-sink", *arguments]:
                given = module_arguments(" ".join(arguments))
                name = given["sink_name"]
                properties = module_arguments(given.get("sink_properties", ""))
                description = properties.get("device.description", name)
                self.null_sinks[name] = (self.next_module, description)
                self.next_module += 1
                self.changed()
                return f"{self.next_module - 1}\n"
            case ["unload-module", index]:
                gone = next(n for n, (i, _) in self.null_sinks.items() if str(i) == index)
                del self.null_sinks[gone]
                if self.default == gone:  # PipeWire falls back to another output
                    self.default = WIRED_SPEAKERS
                self.streams = {
                    k: WIRED_SPEAKERS if v == gone else v for k, v in self.streams.items()
                }
            case ["set-default-sink", sink]:
                self._known(sink)
                self.default = sink
            case ["move-sink-input", index, sink]:
                self._known(sink)
                self.streams[int(index)] = sink
            case ["set-sink-volume", sink, level]:
                self._set(sink, volume=int(level.rstrip("%")))
            case ["set-sink-mute", sink, muted]:
                self._set(sink, muted=muted == "1")
            case ["set-card-profile", card, profile]:
                address = card.removeprefix("bluez_card.").replace("_", ":")
                self.devices[address].profile = profile
            case _:
                raise OperationFailed(f"pactl {' '.join(args)}: unknown command")
        self.changed()
        return ""

    def _known(self, sink: str) -> None:
        if sink not in self._sink_names():
            raise OperationFailed(f"pactl failed: Failure: No such entity ({sink})")

    def _set(self, sink: str, volume: int | None = None, muted: bool | None = None) -> None:
        self._known(sink)
        target: Wired | Device = self.wired.get(sink) or next(
            d for a, d in self.devices.items() if bt_sink(a) == sink
        )
        target.volume = target.volume if volume is None else volume
        target.muted = target.muted if muted is None else muted

    # -- bluetoothctl --

    async def _bluetoothctl(self, command: str, address: str) -> str:
        d = self.devices.get(address)
        if d is None:
            raise OperationFailed(f"bluetoothctl {command} failed: Device {address} not available")
        match command:
            case "info":
                if not d.answers_info:
                    raise OperationFailed("bluetoothctl took too long")
                return "".join(
                    [
                        f"Device {address} (public)\n",
                        f"\tName: {d.name}\n" if d.name else "",
                        f"\tAlias: {d.name or address.replace(':', '-')}\n",
                        f"\tIcon: {d.icon}\n" if d.icon else "",
                        f"\tPaired: {_yes(d.paired)}\n\tTrusted: {_yes(d.trusted)}\n",
                        f"\tConnected: {_yes(d.connected)}\n",
                        f"\tRSSI: 0x{d.rssi & 0xFFFFFFFF:08x} ({d.rssi})\n",
                    ]
                )
            case "pair":
                if not d.pairable:
                    return (
                        f"Attempting to pair with {address}\n"
                        "Failed to pair: org.bluez.Error.AuthenticationFailed\n"
                    )
                d.paired = True
                return (
                    f"Attempting to pair with {address}\n"
                    f"{ANSI_CHG} Device {address} Paired: yes\nPairing successful\n"
                )
            case "trust":
                d.trusted = True
                return f"Changing {address} trust succeeded\n"
            case "connect":
                if not d.reachable:
                    return (
                        f"Attempting to connect to {address}\n"
                        "Failed to connect: org.bluez.Error.Failed br-connection-page-timeout\n"
                    )
                d.connected, d.listed = True, 0
                self.changed()
                return f"Attempting to connect to {address}\nConnection successful\n"
            case "remove":
                if not d.removable:  # bluetoothctl exits 1, which Subprocess raises
                    raise OperationFailed(
                        f"bluetoothctl remove failed: Failed to remove device {address}: "
                        "org.bluez.Error.Failed"
                    )
                d.paired, d.trusted, d.connected = False, False, False
                return "Device has been removed\n"
            case "disconnect":
                d.connected = False
                sink = bt_sink(address)
                if self.default == sink:  # PipeWire falls back to another output
                    self.default = WIRED_SPEAKERS
                self.streams = {
                    k: WIRED_SPEAKERS if v == sink else v for k, v in self.streams.items()
                }
                self.changed()
                return "Successful disconnected\n"
            case _:
                raise OperationFailed(f"bluetoothctl {command}: unknown command")


def module_arguments(text: str) -> dict[str, str]:
    """`key=value` pairs as pipewire-pulse reads a module's arguments, which pactl joins with
    spaces: a bare value ends at a space, a quoted one at its closing quote."""
    found: dict[str, str] = {}
    rest = text.strip()
    while rest:
        key, _, rest = rest.partition("=")
        if rest[:1] in ("'", '"'):
            value, _, rest = rest[1:].partition(rest[0])
        else:
            value, _, rest = rest.partition(" ")
        found[key.strip()] = value
        rest = rest.strip()
    return found


def _yes(flag: bool) -> str:
    return "yes" if flag else "no"


def _sink_json(
    name: str, description: str, volume: int, muted: bool, props: dict[str, str]
) -> dict[str, object]:
    percent = f"{volume}%"
    return {
        "index": 1,
        "name": name,
        "description": description,
        "mute": muted,
        "volume": {
            "front-left": {"value": 0, "value_percent": percent, "db": "0 dB"},
            "front-right": {"value": 0, "value_percent": percent, "db": "0 dB"},
        },
        "properties": props,
    }


# -- the plugin in a real hub --

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
SPEAKERS, HEADSET = "pipewire.speakers", "pipewire.headset"
SET_OUTPUT = "media.audio_output.set_output"
SET_VOLUME = "media.audio_output.set_volume"
CONNECT = "media.audio_output.connect"
SETTINGS: dict[str, JsonValue] = {
    "outputs": [
        {"id": "speakers", "name": "Speakers", "sink": WIRED_SPEAKERS, "bluetooth": SPEAKERS_BT},
        {"id": "headset", "name": "Headset", "bluetooth": HEADSET_BT.lower()},
    ],
    "players": ["spotify.pc"],
    "poll_seconds": 300,
}


def on_machine(machine: Machine) -> Plugin:
    """The plugin, with the sound tools of `machine` in place of the real ones."""

    class OnMachine(PipeWire):
        def __init__(self, host: ConnectionHost[PipewireSettings]) -> None:
            super().__init__(host, machine)

    return dataclasses.replace(
        PLUGIN, connection=OnMachine, suggest=suggestions(lambda: PactlSystem(machine))
    )


async def settled(hub: Hub, connection: str = "pipewire") -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.supervisor.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def started(hub: Hub, settings: Mapping[str, JsonValue] = SETTINGS) -> str:
    connection = await hub.supervisor.add("pipewire", settings)
    assert (await settled(hub, connection)).status == "running"
    return connection


async def restarted(hub: Hub, connection: str) -> None:
    await hub.supervisor.set_enabled(connection, False)
    await hub.supervisor.set_enabled(connection, True)
    assert (await settled(hub, connection)).status == "running"


def value(hub: Hub, entity_id: str) -> AudioOutputState:
    state = hub.registry.state(entity_id)
    assert state is not None
    assert state.status == "live"
    assert isinstance(state.value, AudioOutputState)
    return state.value


def status(hub: Hub, entity_id: str) -> str | None:
    state = hub.registry.state(entity_id)
    return state.status if state else None


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def call(hub: Hub, target: str, op: str, caller: Caller = OWNER, **args: JsonValue) -> None:
    await hub.operations.call(target, op, args, caller)
