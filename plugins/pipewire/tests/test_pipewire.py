import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from assembled import hub_paths, make_hub
from pydantic import JsonValue
from shelter.admin.models import SuggestionOut
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter_core import (
    Caller,
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
)
from shelter_media.audio import AudioOutputFeatures, AudioOutputState
from shelter_pipewire import PLUGIN, bluetooth, connection
from shelter_pipewire.bluetooth import BluetoothDevice, PairedDevice
from shelter_pipewire.entities import BluetoothState
from sound_home import (
    BUDS_BT,
    CONNECT,
    GUEST,
    HEADSET,
    HEADSET_BT,
    NEW_BT,
    OWNER,
    SET_OUTPUT,
    SET_VOLUME,
    SETTINGS,
    SPEAKERS,
    SPEAKERS_BT,
    WIRED_SPEAKERS,
    Device,
    Machine,
    bt_sink,
    call,
    on_machine,
    restarted,
    settled,
    started,
    status,
    until,
    value,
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
            ([{"id": "tv", "name": "TV"}], "give a sink, a bluetooth address or a screen"),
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


PAIRED = [
    PairedDevice(address=SPEAKERS_BT, name="Speakers", output=SPEAKERS),
    PairedDevice(address=HEADSET_BT, name="Headset", output=HEADSET),
    PairedDevice(address=BUDS_BT, name="REDMI Buds 8 Lite", output=None),
]
FORGET = "pipewire.bluetooth.forget"
NAMELESS_BT = "00:00:00:00:00:07"
SPEAKERS_STORED: dict[str, JsonValue] = {
    "id": "speakers",
    "name": "Speakers",
    "sink": WIRED_SPEAKERS,
    "bluetooth": SPEAKERS_BT,
    "screen": None,
}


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


async def names_stored(hub: Hub, connection: str) -> list[JsonValue]:
    return [o.get("name") for o in await outputs_stored(hub, connection) if isinstance(o, dict)]


class TestAddBluetooth:
    async def test_a_scan_lists_the_audio_devices_as_they_are_found(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        assert found(hub) == BluetoothState(paired=PAIRED)
        info = hub.registry.info(BLUETOOTH)
        assert info is not None
        assert not info.guests
        machine.scan_pause = asyncio.Event()

        scanning = asyncio.create_task(scan(hub))
        # Known devices that are not outputs yet, then each one the scan finds.
        await until(
            lambda: found(hub) == BluetoothState(scanning=True, devices=[SONY, BUDS], paired=PAIRED)
        )
        machine.scan_pause.set()
        await scanning

        # Not the smart plug (not audio), not the outputs; the buds were not in range.
        assert found(hub) == BluetoothState(scanning=False, devices=[SONY, BUDS], paired=PAIRED)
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
            "screen": None,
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


async def forget(hub: Hub, address: str, caller: Caller = OWNER) -> None:
    await hub.operations.call(BLUETOOTH, FORGET, {"address": address}, caller, confirmed=True)


class TestPaired:
    async def test_the_paired_audio_devices_list_with_the_outputs_they_are(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        # The outputs first, by their own names, then the rest BlueZ has paired.
        assert found(hub).paired == PAIRED

    async def test_an_added_device_joins_the_paired_ones_as_its_output(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)
        await scan(hub)

        await add(hub, NEW_BT)

        assert found(hub).paired == [
            *PAIRED[:2],
            PairedDevice(address=NEW_BT, name="Sony WH-1000XM5", output=NEW_HEADSET),
            PAIRED[2],
        ]

    async def test_forgetting_an_output_unpairs_it_and_drops_the_output(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)

        await forget(hub, HEADSET_BT.lower())

        assert ("bluetoothctl", "remove", HEADSET_BT) in machine.commands
        assert hub.registry.state(HEADSET) is None
        assert await outputs_stored(hub, connection) == [SPEAKERS_STORED]
        assert found(hub).paired == [PAIRED[0], PAIRED[2]]
        await restarted(hub, connection)
        assert hub.registry.state(HEADSET) is None

    async def test_forgetting_wired_speakers_bluetooth_keeps_them_on_the_cable(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)

        await forget(hub, SPEAKERS_BT)

        assert value(hub, SPEAKERS).connections == ("wired",)
        assert (await outputs_stored(hub, connection))[0] == {
            **SPEAKERS_STORED,
            "bluetooth": None,
        }
        assert found(hub).paired == PAIRED[1:]

    async def test_forgetting_a_device_that_is_no_output_unpairs_it(
        self, hub: Hub, machine: Machine
    ) -> None:
        await started(hub)

        await forget(hub, BUDS_BT)

        assert not machine.devices[BUDS_BT].paired
        assert found(hub).paired == PAIRED[:2]

    async def test_the_only_output_is_not_forgotten(self, hub: Hub, machine: Machine) -> None:
        only: dict[str, JsonValue] = {
            **SETTINGS,
            "outputs": [{"id": "headset", "name": "Headset", "bluetooth": HEADSET_BT}],
        }
        connection = await started(hub, only)

        with pytest.raises(InvalidArguments, match="Headset is the only output"):
            await forget(hub, HEADSET_BT)

        # Refused before BlueZ was asked: nothing changed.
        assert ("bluetoothctl", "remove", HEADSET_BT) not in machine.commands
        assert machine.devices[HEADSET_BT].paired
        assert hub.registry.state(HEADSET) is not None
        assert await outputs_stored(hub, connection) == [
            {
                "id": "headset",
                "name": "Headset",
                "sink": None,
                "bluetooth": HEADSET_BT,
                "screen": None,
            }
        ]

    async def test_a_remove_refused_while_bluez_hangs_keeps_the_output(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        headset = machine.devices[HEADSET_BT]
        headset.removable, headset.answers_info = False, False

        with pytest.raises(OperationFailed, match="could not unpair it"):
            await forget(hub, HEADSET_BT)

        # info failed, but BlueZ still lists the device: not taken as gone.
        assert headset.paired
        assert hub.registry.state(HEADSET) is not None
        assert len(await outputs_stored(hub, connection)) == 2

    async def test_an_output_whose_device_bluez_forgot_already_is_forgotten(
        self, hub: Hub, machine: Machine
    ) -> None:
        connection = await started(hub)
        del machine.devices[HEADSET_BT]  # bluetoothctl fails: "Device … not available"

        await forget(hub, HEADSET_BT)

        assert hub.registry.state(HEADSET) is None
        assert await outputs_stored(hub, connection) == [SPEAKERS_STORED]

    async def test_a_refused_remove_names_no_address(self, hub: Hub, machine: Machine) -> None:
        await started(hub)
        machine.devices[BUDS_BT].removable = False

        with pytest.raises(OperationFailed, match=r"org\.bluez\.Error\.Failed") as failed:
            await forget(hub, BUDS_BT)

        # The person knows the device by its name.
        assert BUDS_BT not in str(failed.value)
        assert "device the device" not in str(failed.value)
        assert machine.devices[BUDS_BT].paired
        assert found(hub).paired == PAIRED

    async def test_a_device_without_a_name_has_none(self, hub: Hub, machine: Machine) -> None:
        machine.devices[NAMELESS_BT] = Device(None)
        await started(hub)

        # Not its address, which BlueZ gives as its alias: the UI words a nameless device.
        assert found(hub).paired == [
            *PAIRED,
            PairedDevice(address=NAMELESS_BT, name=None, output=None),
        ]

    async def test_guests_may_not_forget(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(PermissionDenied):
            await forget(hub, BUDS_BT, GUEST)


class TestNameless:
    async def test_a_nameless_device_s_output_takes_the_name_the_page_gives(
        self, hub: Hub, machine: Machine
    ) -> None:
        machine.nearby[NAMELESS_BT] = Device(None, paired=False)
        connection = await started(hub)
        await scan(hub)

        await add(hub, NAMELESS_BT, name="Ήχος Bluetooth")

        assert (await names_stored(hub, connection))[-1] == "Ήχος Bluetooth"

    async def test_without_a_name_from_the_caller_either_it_is_bluetooth_audio(
        self, hub: Hub, machine: Machine
    ) -> None:
        machine.nearby[NAMELESS_BT] = Device(None, paired=False)
        connection = await started(hub)
        await scan(hub)

        await add(hub, NAMELESS_BT)

        assert (await names_stored(hub, connection))[-1] == "Bluetooth audio"


def test_adding_bluetooth_devices_is_no_agent_tool(hub: Hub) -> None:
    for op in (SCAN, ADD, FORGET):
        assert not hub.operations.catalog.spec(op).meta.agent, op


class TestSuggestions:
    async def test_an_output_s_sink_suggests_the_wired_sinks(
        self, hub: Hub, machine: Machine
    ) -> None:
        machine.devices[HEADSET_BT].connected = True  # its sink is found by its address
        machine.null_sinks["shelter_tv"] = (1, "TV")  # a screen output's, not a cable's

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
    return await hub.operations.call("connections", "connections.suggest", args, OWNER)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
