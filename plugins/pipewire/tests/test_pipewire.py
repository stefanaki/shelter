"""The pipewire plugin in a real hub, against a double of the machine's sound tools at the
plugin's command seam: `pactl` (JSON output, `subscribe`) and `bluetoothctl` (as BlueZ 5.88
prints it, colours included) over an in-memory sound system. The plugin's parsing of their
output runs for real."""

import asyncio
import dataclasses
import json
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from assembled import hub_paths, make_hub
from pydantic import JsonValue
from shelter.admin.models import SuggestionOut
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.supervisor import ConnectionInfo
from shelter.uis import find_ui
from shelter_core import (
    Caller,
    ConnectionHost,
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
    Plugin,
)
from shelter_media.audio import AudioOutputFeatures, AudioOutputState
from shelter_pipewire import PLUGIN, bluetooth, connection
from shelter_pipewire.bluetooth import BluetoothDevice
from shelter_pipewire.connection import PipeWire
from shelter_pipewire.entities import BluetoothState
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
    name: str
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
    default: str = WIRED_SPEAKERS
    streams: dict[int, str] = field(default_factory=lambda: {7: WIRED_SPEAKERS})
    up: bool = True
    commands: list[tuple[str, ...]] = field(default_factory=list[tuple[str, ...]])
    events: asyncio.Queue[str] = field(default_factory=asyncio.Queue[str])

    def changed(self, kind: str = "sink") -> None:
        self.events.put_nowait(f"Event 'change' on {kind} #1\n")

    def changes(self) -> list[tuple[str, ...]]:
        """The commands that change something."""
        reads = {"list", "get-default-sink", "info"}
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
                return "".join(f"Device {a} {d.name}\n" for a, d in self.devices.items())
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
            yield f"{ANSI_NEW} Device {address} {d.name}\n"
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
        for address, d in self.devices.items():
            if not d.connected:
                continue
            d.listed += 1
            if d.listed > d.sink_after:
                props = {"api.bluez5.address": address}
                out.append(_sink_json(bt_sink(address), d.name, d.volume, d.muted, props))
        return out

    def _sink_names(self) -> set[str]:
        names = set(self.wired)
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
                return "".join(
                    [
                        f"Device {address} (public)\n\tName: {d.name}\n\tAlias: {d.name}\n",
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


@pytest.fixture
def machine(monkeypatch: pytest.MonkeyPatch) -> Machine:
    monkeypatch.setattr(connection, "SETTLE_SECONDS", 0.01)
    monkeypatch.setattr(connection, "SINK_POLL_SECONDS", 0.0)
    return Machine()


@pytest.fixture
async def hub(tmp_path: Path, machine: Machine) -> AsyncIterator[Hub]:
    hub = make_hub(hub_paths(tmp_path), [on_machine(machine)])
    async with hub.running():
        yield hub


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
    await hub.supervisor.operations.call(target, op, args, caller)


# What the speakers and the headset are, whatever they do.
SPEAKERS_ARE: dict[str, object] = {
    "connections": ("wired", "bluetooth"),
    "players": ("spotify.pc",),
    "features": AudioOutputFeatures(bluetooth=True),
}
HEADSET_IS: dict[str, object] = {**SPEAKERS_ARE, "connections": ("bluetooth",)}


def speakers(**doing: object) -> AudioOutputState:
    return AudioOutputState.model_validate({**SPEAKERS_ARE, **doing})


def headset(**doing: object) -> AudioOutputState:
    return AudioOutputState.model_validate({**HEADSET_IS, **doing})


SPEAKERS_WIRED = speakers(active=True, connected=True, connection="wired", volume=64, muted=False)
HEADSET_OFF = headset(active=False, connected=False, connection="bluetooth")
HEADSET_ON = headset(active=False, connected=True, connection="bluetooth", volume=50, muted=False)


class TestStart:
    async def test_each_output_is_an_entity_with_its_connections_and_players(
        self, hub: Hub
    ) -> None:
        await started(hub)

        info = hub.registry.info(SPEAKERS)
        assert info is not None
        assert (info.types, info.name, info.guests) == (
            ("pipewire.output", "media.audio_output"),
            "Speakers",
            True,
        )
        assert value(hub, SPEAKERS) == SPEAKERS_WIRED
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_no_sound_system_fails_the_start(self, hub: Hub, machine: Machine) -> None:
        machine.up = False
        connection = await hub.supervisor.add("pipewire", SETTINGS)

        info = await settled(hub, connection)
        assert info.status == "error"
        assert info.problem is not None
        assert "Connection refused" in info.problem

    @pytest.mark.parametrize(
        ("outputs", "reason"),
        [
            ([{"id": "tv", "name": "TV"}], "give a sink, a bluetooth address, or both"),
            (
                [{"id": "a", "name": "A", "sink": "x"}, {"id": "a", "name": "B", "sink": "y"}],
                "output ids must be distinct",
            ),
            ([{"id": "a", "name": "A", "bluetooth": "nope"}], "should match pattern"),
            (
                [{"id": "bluetooth", "name": "BT", "sink": "x"}],
                "bluetooth is no output id: it names the Bluetooth entity",
            ),
        ],
    )
    async def test_settings_that_do_not_make_sense_are_refused(
        self, hub: Hub, outputs: JsonValue, reason: str
    ) -> None:
        with pytest.raises(InvalidArguments, match=reason):
            await hub.supervisor.add("pipewire", {"outputs": outputs})


class TestSetOutput:
    async def test_a_headset_is_connected_put_in_music_mode_and_gets_the_sound(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[HEADSET_BT].sink_after = 3  # its sink takes a moment to appear

        await call(hub, HEADSET, SET_OUTPUT)

        sink = bt_sink(HEADSET_BT)
        assert machine.changes() == [
            ("bluetoothctl", "connect", HEADSET_BT),
            (
                "pactl",
                "set-card-profile",
                f"bluez_card.{HEADSET_BT.replace(':', '_')}",
                "a2dp-sink",
            ),
            ("pactl", "set-default-sink", sink),
            ("pactl", "move-sink-input", "7", sink),
        ]
        assert value(hub, HEADSET) == HEADSET_ON.model_copy(update={"active": True})
        assert not value(hub, SPEAKERS).active

    async def test_the_speakers_switch_between_bluetooth_and_cable(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await call(hub, SPEAKERS, SET_OUTPUT, connection="bluetooth")
        assert machine.default == bt_sink(SPEAKERS_BT)
        assert value(hub, SPEAKERS).connection == "bluetooth"

        await call(hub, SPEAKERS, SET_OUTPUT, connection="wired")
        # The speakers listen to Bluetooth while it is connected: it is let go of.
        assert not machine.devices[SPEAKERS_BT].connected
        assert machine.default == WIRED_SPEAKERS
        assert machine.streams == {7: WIRED_SPEAKERS}
        assert value(hub, SPEAKERS) == SPEAKERS_WIRED

    async def test_without_a_connection_the_one_used_last_is_used_again(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        await call(hub, SPEAKERS, SET_OUTPUT, connection="bluetooth")
        await call(hub, HEADSET, SET_OUTPUT)

        # Also after a restart.
        await restarted(hub, connection)
        await call(hub, SPEAKERS, SET_OUTPUT)

        assert machine.default == bt_sink(SPEAKERS_BT)
        assert value(hub, SPEAKERS).connection == "bluetooth"

    async def test_a_headset_that_is_off_fails_with_advice(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[HEADSET_BT].reachable = False

        with pytest.raises(OperationFailed, match="is it on and nearby"):
            await call(hub, HEADSET, SET_OUTPUT)

        assert machine.default == WIRED_SPEAKERS
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_a_failed_switch_leaves_the_speakers_as_they_were(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[SPEAKERS_BT].reachable = False

        with pytest.raises(OperationFailed):
            await call(hub, SPEAKERS, SET_OUTPUT, connection="bluetooth")

        assert value(hub, SPEAKERS) == SPEAKERS_WIRED

    async def test_a_sink_that_never_appears_fails_the_switch(
        self, hub: Hub, machine: Machine, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(connection, "SINK_WAIT_SECONDS", 0.05)
        await started(hub)
        machine.devices[HEADSET_BT].sink_after = 10**6

        with pytest.raises(OperationFailed, match="no sound output appeared"):
            await call(hub, HEADSET, SET_OUTPUT)

    async def test_a_connection_the_output_lacks_is_refused(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments):
            await call(hub, HEADSET, SET_OUTPUT, connection="wired")

    async def test_guests_may_switch(self, hub: Hub, machine: Machine) -> None:
        await started(hub)

        await call(hub, HEADSET, SET_OUTPUT, GUEST)

        assert machine.default == bt_sink(HEADSET_BT)


class TestVolumeAndConnect:
    async def test_volume_and_mute_change_the_sink_in_use(self, hub: Hub, machine: Machine) -> None:
        await started(hub)

        await call(hub, SPEAKERS, SET_VOLUME, level=30)
        await call(hub, SPEAKERS, SET_VOLUME, muted=True)

        assert machine.changes() == [
            ("pactl", "set-sink-volume", WIRED_SPEAKERS, "30%"),
            ("pactl", "set-sink-mute", WIRED_SPEAKERS, "1"),
        ]
        assert (value(hub, SPEAKERS).volume, value(hub, SPEAKERS).muted) == (30, True)

    async def test_volume_of_an_output_that_is_not_connected_fails(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(OperationFailed, match="Headset is not connected"):
            await call(hub, HEADSET, SET_VOLUME, level=30)

    async def test_connect_and_disconnect_leave_the_sound_where_it_is(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await call(hub, HEADSET, CONNECT, connected=True)
        assert value(hub, HEADSET) == HEADSET_ON
        assert machine.default == WIRED_SPEAKERS

        await call(hub, HEADSET, CONNECT, connected=False)
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_a_cable_only_output_has_nothing_to_connect(self, hub: Hub) -> None:
        settings: dict[str, JsonValue] = {
            "outputs": [{"id": "speakers", "name": "Speakers", "sink": WIRED_SPEAKERS}]
        }
        await started(hub, settings)

        assert value(hub, SPEAKERS).features == AudioOutputFeatures(bluetooth=False)
        assert value(hub, SPEAKERS).connections == ("wired",)
        with pytest.raises(InvalidArguments, match="Speakers has no Bluetooth"):
            await call(hub, SPEAKERS, CONNECT, connected=True)


class TestChanges:
    async def test_a_change_made_elsewhere_shows_without_waiting_for_the_poll(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        machine.devices[HEADSET_BT].connected = True
        machine.default = bt_sink(HEADSET_BT)
        machine.changed("server")

        await until(lambda: value(hub, HEADSET).active)
        assert not value(hub, SPEAKERS).active

    async def test_outputs_go_offline_when_the_sound_system_stops_answering(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        machine.up = False
        machine.changed()

        await until(lambda: status(hub, SPEAKERS) == "offline")

    async def test_following_starts_again_after_the_sound_system_restarts(
        self, hub: Hub, machine: Machine, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(connection, "RECONNECT_SECONDS", 0.01)
        await started(hub)
        machine.up = False
        machine.changed()  # the last event: `pactl subscribe` ends after it
        await until(lambda: status(hub, SPEAKERS) == "offline")

        machine.up = True
        await asyncio.sleep(0.05)
        machine.default = bt_sink(HEADSET_BT)
        machine.devices[HEADSET_BT].connected = True
        machine.changed()

        await until(lambda: status(hub, HEADSET) == "live" and value(hub, HEADSET).active)


BLUETOOTH = "pipewire.bluetooth"
SCAN, ADD = "pipewire.bluetooth.scan", "pipewire.bluetooth.add"
NEW_HEADSET = "pipewire.sony_wh_1000xm5"
SONY = BluetoothDevice(address=NEW_BT, name="Sony WH-1000XM5", paired=False, rssi=-48)
BUDS = BluetoothDevice(address=BUDS_BT, name="REDMI Buds 8 Lite", paired=True)


def found(hub: Hub) -> BluetoothState:
    state = hub.registry.state(BLUETOOTH)
    assert state is not None
    assert isinstance(state.value, BluetoothState)
    return state.value


async def scan(hub: Hub, caller: Caller = OWNER) -> None:
    await call(hub, BLUETOOTH, SCAN, caller, seconds=3)


async def add(hub: Hub, address: str, **args: JsonValue) -> None:
    await call(hub, BLUETOOTH, ADD, OWNER, address=address, **args)


async def outputs_stored(hub: Hub, connection: str) -> list[JsonValue]:
    outputs = (await hub.supervisor.get(connection)).settings["outputs"]
    assert isinstance(outputs, list)
    return outputs


class TestAddBluetooth:
    async def test_a_scan_lists_the_audio_devices_as_they_are_found(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        assert found(hub) == BluetoothState()
        info = hub.registry.info(BLUETOOTH)
        assert info is not None
        assert not info.guests
        machine.scan_pause = asyncio.Event()

        scanning = asyncio.create_task(scan(hub))
        # Known devices that are not outputs yet, then each one the scan finds.
        await until(lambda: found(hub) == BluetoothState(scanning=True, devices=[SONY, BUDS]))
        machine.scan_pause.set()
        await scanning

        # Not the smart plug (not audio), not the outputs; the buds were not in range.
        assert found(hub) == BluetoothState(scanning=False, devices=[SONY, BUDS])
        assert ("bluetoothctl", "--timeout", "3", "scan", "on") in machine.commands

    async def test_adding_a_device_pairs_trusts_and_connects_it_as_an_output(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        await scan(hub)

        await add(hub, NEW_BT.lower())

        assert ("bluetoothctl", "--agent", "NoInputNoOutput", "pair", NEW_BT) in machine.commands
        assert ("bluetoothctl", "trust", NEW_BT) in machine.commands
        assert value(hub, NEW_HEADSET) == HEADSET_ON
        assert found(hub).devices == [BUDS]
        assert (await outputs_stored(hub, connection))[-1] == {
            "id": "sony_wh_1000xm5",
            "name": "Sony WH-1000XM5",
            "sink": None,
            "bluetooth": NEW_BT,
        }

        # Also after a restart.
        await restarted(hub, connection)
        assert value(hub, NEW_HEADSET).connected

    async def test_a_device_is_found_again_when_bluez_forgot_it(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await add(hub, NEW_BT, name="Sony")

        assert machine.devices[NEW_BT].paired
        assert value(hub, "pipewire.sony").connected

    async def test_a_paired_device_is_only_trusted_and_added(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[BUDS_BT].trusted = False

        await add(hub, BUDS_BT)

        assert not [c for c in machine.commands if "pair" in c]
        assert machine.devices[BUDS_BT].trusted
        assert value(hub, "pipewire.redmi_buds_8_lite").connected

    async def test_a_device_not_in_pairing_mode_is_not_added(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        machine.nearby.pop(NEW_BT)

        with pytest.raises(OperationFailed, match="put it in pairing mode"):
            await add(hub, NEW_BT)

        assert len(await outputs_stored(hub, connection)) == 2

    async def test_a_scan_that_does_not_end_fails_the_add(
        self, hub: Hub, machine: Machine, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(bluetooth, "FIND_SECONDS", 0)
        monkeypatch.setattr(bluetooth, "SCAN_GRACE_SECONDS", 0.05)
        connection = await started(hub)
        machine.scan_hangs = True

        with pytest.raises(OperationFailed, match="the Bluetooth scan did not end"):
            await add(hub, NEW_BT)

        assert len(await outputs_stored(hub, connection)) == 2

    async def test_a_scan_that_does_not_end_fails_and_stops_scanning(
        self, hub: Hub, machine: Machine, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # A 3 s scan then waits 0.05 s for each line.
        monkeypatch.setattr(bluetooth, "SCAN_GRACE_SECONDS", -2.95)
        await started(hub)
        machine.scan_hangs = True

        with pytest.raises(OperationFailed, match="the Bluetooth scan did not end"):
            await scan(hub)

        assert not found(hub).scanning

    async def test_a_refused_pairing_adds_nothing(self, hub: Hub, machine: Machine) -> None:
        connection = await started(hub)
        await scan(hub)
        machine.devices[NEW_BT].pairable = False

        with pytest.raises(OperationFailed, match="AuthenticationFailed"):
            await add(hub, NEW_BT)

        assert len(await outputs_stored(hub, connection)) == 2
        assert hub.registry.state(NEW_HEADSET) is None

    async def test_a_device_that_is_an_output_already_is_refused(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="Headset is that device already"):
            await add(hub, HEADSET_BT)

    async def test_guests_may_not_scan(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(PermissionDenied):
            await scan(hub, GUEST)


def test_adding_bluetooth_devices_is_no_agent_tool(hub: Hub) -> None:
    for op in (SCAN, ADD):
        assert not hub.supervisor.operations.catalog.spec(op).meta.agent, op


class TestSuggestions:
    async def test_an_output_s_sink_suggests_the_wired_sinks(
        self, hub: Hub, machine: Machine
    ) -> None:
        machine.devices[HEADSET_BT].connected = True  # its sink is found by its address

        found = await suggest(hub, ["outputs", 1, "sink"])

        assert found == [
            SuggestionOut(value=WIRED_SPEAKERS, label="USB Audio Speakers", detail=None)
        ]

    async def test_an_output_s_bluetooth_suggests_the_audio_devices_the_machine_knows(
        self, hub: Hub, machine: Machine
    ) -> None:
        machine.devices["00:00:00:00:00:06"] = Device("Pixel 9", icon="phone")

        found = await suggest(hub, ["outputs", 0, "bluetooth"])

        assert found == [
            SuggestionOut(value=SPEAKERS_BT, label="EDIFIER R1700BT", detail=SPEAKERS_BT),
            SuggestionOut(value=HEADSET_BT, label="EDIFIER WH700NB Pro", detail=HEADSET_BT),
            SuggestionOut(value=BUDS_BT, label="REDMI Buds 8 Lite", detail=BUDS_BT),
        ]

    async def test_no_sound_system_gives_no_suggestions(self, hub: Hub, machine: Machine) -> None:
        machine.up = False

        assert await suggest(hub, ["outputs", 0, "sink"]) == []


async def suggest(hub: Hub, path: list[JsonValue]) -> object:
    args: dict[str, JsonValue] = {"plugin": "pipewire", "path": path, "settings": SETTINGS}
    return await hub.supervisor.operations.call("connections", "connections.suggest", args, OWNER)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
