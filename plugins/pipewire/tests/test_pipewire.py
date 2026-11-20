"""The pipewire plugin in a real hub, against a double of the machine's sound tools at the
plugin's command seam: `pactl` (JSON output, `subscribe`) and `bluetoothctl` over an
in-memory sound system. The plugin's parsing of their output runs for real."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import pytest
import shelter_pipewire
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.hub import Hub
from shelter_core import InvalidArguments, OperationFailed
from shelter_core.audio import AudioOutput
from shelter_pipewire import PLUGIN

# -- the machine: a USB sound card's speaker output, and three Bluetooth devices --
WIRED_SPEAKERS = "alsa_output.usb-Generic_USB_Audio-00.HiFi__Speaker__sink"
SPEAKERS_BT = "00:00:00:00:00:01"
HEADSET_BT = "00:00:00:00:00:02"
BUDS_BT = "00:00:00:00:00:03"
CALL_PROFILE = "headset-head-unit"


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
            case ("bluetoothctl", command, address):
                return await self._bluetoothctl(command, address)
            case _:
                raise OperationFailed(f"{argv[0]} is not installed")

    async def follow(self, argv: Sequence[str]) -> AsyncIterator[str]:
        assert tuple(argv) == ("pactl", "subscribe")
        while self.up:
            yield await self.events.get()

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
                return f"Device {address} (public)\n\tName: {d.name}\n\tConnected: " + (
                    "yes\n" if d.connected else "no\n"
                )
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
SETTINGS: dict[str, JsonValue] = {
    "outputs": [
        {"id": "speakers", "name": "Speakers", "sink": WIRED_SPEAKERS, "bluetooth": SPEAKERS_BT},
        {"id": "headset", "name": "Headset", "bluetooth": HEADSET_BT.lower()},
    ],
    "players": ["spotify.pc"],
    "poll_seconds": 300,
}


@pytest.fixture
def machine(monkeypatch: pytest.MonkeyPatch) -> Machine:
    machine = Machine()
    monkeypatch.setattr(shelter_pipewire, "Subprocess", lambda: machine)
    monkeypatch.setattr(shelter_pipewire, "SETTLE_SECONDS", 0.01)
    monkeypatch.setattr(shelter_pipewire, "SINK_POLL_SECONDS", 0.0)
    return machine


@pytest.fixture
async def hub(tmp_path: Path, machine: Machine) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[PLUGIN])
    async with hub.running():
        yield hub


async def settled(hub: Hub, connection: str = "pipewire") -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def started(hub: Hub, settings: Mapping[str, JsonValue] = SETTINGS) -> str:
    connection = await hub.connections.add("pipewire", settings)
    assert (await settled(hub, connection)).status == "running"
    return connection


def value(hub: Hub, entity_id: str) -> AudioOutput:
    state = hub.state.get(entity_id)
    assert state is not None
    assert state.status == "live"
    assert isinstance(state.value, AudioOutput)
    return state.value


def status(hub: Hub, entity_id: str) -> str | None:
    state = hub.state.get(entity_id)
    return state.status if state else None


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def run(hub: Hub, op: str, caller: Caller = OWNER, **args: JsonValue) -> None:
    await hub.operations.run(op, args, caller)


SPEAKERS_WIRED = AudioOutput(
    active=True, connected=True, connection="wired", volume=64, muted=False
)
HEADSET_OFF = AudioOutput(active=False, connected=False, connection="bluetooth")


class TestStart:
    async def test_each_output_is_an_entity_with_its_connections_and_players(
        self, hub: Hub
    ) -> None:
        await started(hub)

        speakers = hub.operations.validate("audio.connect", {"output": SPEAKERS, "connected": True})
        assert speakers.entity is not None
        assert (speakers.entity.type_id, speakers.entity.name) == ("audio_output", "Speakers")
        assert speakers.entity.guests
        assert speakers.entity.capabilities == {"volume", "mute", "connect"}
        assert speakers.entity.options == {
            "connections": ("wired", "bluetooth"),
            "players": ("spotify.pc",),
        }
        assert value(hub, SPEAKERS) == SPEAKERS_WIRED
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_no_sound_system_fails_the_start(self, hub: Hub, machine: Machine) -> None:
        machine.up = False
        connection = await hub.connections.add("pipewire", SETTINGS)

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
        ],
    )
    async def test_settings_that_do_not_make_sense_are_refused(
        self, hub: Hub, outputs: JsonValue, reason: str
    ) -> None:
        with pytest.raises(InvalidArguments, match=reason):
            await hub.connections.add("pipewire", {"outputs": outputs})


class TestSetOutput:
    async def test_a_headset_is_connected_put_in_music_mode_and_gets_the_sound(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[HEADSET_BT].sink_after = 3  # its sink takes a moment to appear

        await run(hub, "audio.set_output", output=HEADSET)

        headset = bt_sink(HEADSET_BT)
        assert machine.changes() == [
            ("bluetoothctl", "connect", HEADSET_BT),
            (
                "pactl",
                "set-card-profile",
                f"bluez_card.{HEADSET_BT.replace(':', '_')}",
                "a2dp-sink",
            ),
            ("pactl", "set-default-sink", headset),
            ("pactl", "move-sink-input", "7", headset),
        ]
        assert value(hub, HEADSET) == AudioOutput(
            active=True, connected=True, connection="bluetooth", volume=50, muted=False
        )
        assert not value(hub, SPEAKERS).active

    async def test_the_speakers_switch_between_bluetooth_and_cable(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await run(hub, "audio.set_output", output=SPEAKERS, connection="bluetooth")
        assert machine.default == bt_sink(SPEAKERS_BT)
        assert value(hub, SPEAKERS).connection == "bluetooth"

        await run(hub, "audio.set_output", output=SPEAKERS, connection="wired")
        # The speakers listen to Bluetooth while it is connected: it is let go of.
        assert not machine.devices[SPEAKERS_BT].connected
        assert machine.default == WIRED_SPEAKERS
        assert machine.streams == {7: WIRED_SPEAKERS}
        assert value(hub, SPEAKERS) == SPEAKERS_WIRED

    async def test_without_a_connection_the_one_used_last_is_used_again(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        await run(hub, "audio.set_output", output=SPEAKERS, connection="bluetooth")
        await run(hub, "audio.set_output", output=HEADSET)

        # Also after a restart.
        await hub.connections.set_enabled(connection, False)
        await hub.connections.set_enabled(connection, True)
        await settled(hub, connection)
        await run(hub, "audio.set_output", output=SPEAKERS)

        assert machine.default == bt_sink(SPEAKERS_BT)
        assert value(hub, SPEAKERS).connection == "bluetooth"

    async def test_a_headset_that_is_off_fails_with_advice(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[HEADSET_BT].reachable = False

        with pytest.raises(OperationFailed, match="is it on and nearby"):
            await run(hub, "audio.set_output", output=HEADSET)

        assert machine.default == WIRED_SPEAKERS
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_a_failed_switch_leaves_the_speakers_as_they_were(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        machine.devices[SPEAKERS_BT].reachable = False

        with pytest.raises(OperationFailed):
            await run(hub, "audio.set_output", output=SPEAKERS, connection="bluetooth")

        assert value(hub, SPEAKERS) == SPEAKERS_WIRED

    async def test_a_sink_that_never_appears_fails_the_switch(
        self, hub: Hub, machine: Machine, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(shelter_pipewire, "SINK_WAIT_SECONDS", 0.05)
        await started(hub)
        machine.devices[HEADSET_BT].sink_after = 10**6

        with pytest.raises(OperationFailed, match="no sound output appeared"):
            await run(hub, "audio.set_output", output=HEADSET)

    async def test_a_connection_the_output_lacks_is_refused(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments):
            await run(hub, "audio.set_output", output=HEADSET, connection="wired")

    async def test_guests_may_switch(self, hub: Hub, machine: Machine) -> None:
        await started(hub)

        await run(hub, "audio.set_output", GUEST, output=HEADSET)

        assert machine.default == bt_sink(HEADSET_BT)


class TestVolumeAndConnect:
    async def test_volume_and_mute_change_the_sink_in_use(self, hub: Hub, machine: Machine) -> None:
        await started(hub)

        await run(hub, "audio.set_volume", output=SPEAKERS, level=30)
        await run(hub, "audio.set_volume", output=SPEAKERS, muted=True)

        assert machine.changes() == [
            ("pactl", "set-sink-volume", WIRED_SPEAKERS, "30%"),
            ("pactl", "set-sink-mute", WIRED_SPEAKERS, "1"),
        ]
        assert (value(hub, SPEAKERS).volume, value(hub, SPEAKERS).muted) == (30, True)

    async def test_volume_of_an_output_that_is_not_connected_fails(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(OperationFailed, match="Headset is not connected"):
            await run(hub, "audio.set_volume", output=HEADSET, level=30)

    async def test_connect_and_disconnect_leave_the_sound_where_it_is(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await run(hub, "audio.connect", output=HEADSET, connected=True)
        assert value(hub, HEADSET) == AudioOutput(
            active=False, connected=True, connection="bluetooth", volume=50, muted=False
        )
        assert machine.default == WIRED_SPEAKERS

        await run(hub, "audio.connect", output=HEADSET, connected=False)
        assert value(hub, HEADSET) == HEADSET_OFF

    async def test_a_cable_only_output_has_nothing_to_connect(self, hub: Hub) -> None:
        settings: dict[str, JsonValue] = {
            "outputs": [{"id": "speakers", "name": "Speakers", "sink": WIRED_SPEAKERS}]
        }
        await started(hub, settings)

        speakers = hub.operations.validate("audio.set_volume", {"output": SPEAKERS}).entity
        assert speakers is not None
        assert speakers.capabilities == {"volume", "mute"}
        with pytest.raises(InvalidArguments, match="Speakers has no Bluetooth"):
            await run(hub, "audio.connect", output=SPEAKERS, connected=True)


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
        monkeypatch.setattr(shelter_pipewire, "RECONNECT_SECONDS", 0.01)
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
