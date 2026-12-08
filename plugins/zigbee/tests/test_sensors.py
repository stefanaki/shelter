from pathlib import Path

from shelter_core import Change, EventEmitted
from shelter_zigbee.entities.remote import LastPress, Pressed, RemoteState
from shelter_zigbee.entities.sensor import Cleared, Detected, SensorState
from z2m_double import fixture
from zigbee_home import Network, network, until

MOTION = fixture("motion_sensor")
DOOR = fixture("door_sensor")
LEAK = fixture("leak_sensor")
REMOTE = fixture("remote")
SWITCH = fixture("two_gang_switch")

MOTION_SENSOR = f"zigbee.{MOTION.ieee_address}-sensor"
DOOR_SENSOR = f"zigbee.{DOOR.ieee_address}-sensor"
LEAK_SENSOR = f"zigbee.{LEAK.ieee_address}-sensor"
KITCHEN_SENSOR = f"zigbee.{SWITCH.ieee_address}-sensor"
BEDSIDE_REMOTE = f"zigbee.{REMOTE.ieee_address}-remote"
KITCHEN_REMOTE = f"zigbee.{SWITCH.ieee_address}-remote"


def sensor(net: Network, entity_id: str) -> SensorState:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, SensorState), entity_id
    return state.value


def remote(net: Network, entity_id: str) -> RemoteState:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, RemoteState), entity_id
    return state.value


def status(net: Network, entity_id: str) -> str | None:
    state = net.hub.registry.state(entity_id)
    return state.status if state is not None else None


def emitted(changes: list[Change]) -> list[object]:
    return [change.event for change in changes if isinstance(change, EventEmitted)]


# -- sensors --


async def test_a_sensor_shows_each_reading_it_has_and_none_for_the_rest(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        motion = sensor(net, MOTION_SENSOR)
        assert (motion.occupancy, motion.illuminance, motion.temperature) == (False, 120, 20.4)
        assert (motion.humidity, motion.contact, motion.co2, motion.power) == (None,) * 4
        assert motion.measured == ["temperature", "illuminance"]
        assert motion.fields == ["temperature", "occupancy", "illuminance"]
        assert sensor(net, DOOR_SENSOR).contact is True
        assert sensor(net, LEAK_SENSOR).water_leak is False
        kitchen = sensor(net, KITCHEN_SENSOR)
        assert kitchen.measured == ["power", "energy"]
        info = net.hub.registry.info(MOTION_SENSOR)
        assert info is not None and info.name == "Hall motion"


async def test_a_sensor_s_readings_leave_the_device_entity(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        motion = net.device(MOTION.ieee_address)
        properties = {v.expose.property for v in [*motion.config, *motion.values]}
        assert properties.isdisjoint({"occupancy", "illuminance", "temperature"})
        assert "led_indication" in properties


async def test_a_motion_sensor_emits_detected_and_cleared_as_its_occupancy_changes(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=MOTION_SENSOR)
        await net.add()

        await net.z2m.publish("Hall motion", {"occupancy": True, "illuminance": 80})
        await net.z2m.publish("Hall motion", {"occupancy": True, "illuminance": 60})
        await net.z2m.publish("Hall motion", {"occupancy": False})

        await until(lambda: sensor(net, MOTION_SENSOR).occupancy is False and changes)
        await until(lambda: len(emitted(changes)) >= 2)
        # The state it started with is no change, and a reading beside it is none either.
        assert emitted(changes) == [Detected(kind="motion"), Cleared(kind="motion")]


async def test_an_opened_door_and_a_leak_are_detected(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, type="zigbee.sensor")
        await net.add()

        # A contact sensor says true while closed.
        await net.z2m.publish("Back door", {"contact": False})
        await net.z2m.publish("Bathroom leak", {"water_leak": True})

        await until(lambda: len(emitted(changes)) >= 2)
        assert emitted(changes) == [Detected(kind="contact"), Detected(kind="leak")]
        assert sensor(net, DOOR_SENSOR).contact is False


async def test_an_offline_sensor_emits_nothing_when_it_is_back(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=LEAK_SENSOR)
        await net.add()

        await net.z2m.publish("Bathroom leak/availability", {"state": "offline"})
        await until(lambda: status(net, LEAK_SENSOR) == "offline")
        await net.z2m.publish("Bathroom leak/availability", {"state": "online"})
        await net.z2m.publish("Bathroom leak", {"water_leak": True})

        await until(lambda: sensor(net, LEAK_SENSOR).water_leak is True)
        assert emitted(changes) == [Detected(kind="leak")]


# -- remotes --


async def test_a_remote_emits_pressed_once_per_action_message(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=BEDSIDE_REMOTE)
        await net.add()

        await net.z2m.publish("Bedside remote", {"action": "on_press", "linkquality": 90})
        await net.z2m.publish("Bedside remote", {"action": "on_press", "linkquality": 90})
        await net.z2m.publish("Bedside remote", {"battery": 80, "linkquality": 90})
        await net.z2m.publish("Bedside remote", {"action": "off_hold", "action_duration": 2})

        await until(lambda: len(emitted(changes)) >= 3)
        assert emitted(changes) == [
            Pressed(action="on_press", endpoint=None),
            Pressed(action="on_press", endpoint=None),
            Pressed(action="off_hold", endpoint=None),
        ]
        await until(lambda: remote(net, BEDSIDE_REMOTE).battery == 80)
        assert "up_hold" in remote(net, BEDSIDE_REMOTE).actions


async def test_a_remote_keeps_its_last_press_and_when_it_came(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert remote(net, BEDSIDE_REMOTE).last is None

        net.clock.now += 30
        await net.z2m.publish("Bedside remote", {"action": "up_hold"})

        await until(lambda: remote(net, BEDSIDE_REMOTE).last is not None)
        assert remote(net, BEDSIDE_REMOTE).last == LastPress(
            action="up_hold", endpoint=None, at=net.clock.now
        )
        await net.z2m.publish("Bedside remote", {"battery": 70})
        await until(lambda: remote(net, BEDSIDE_REMOTE).battery == 70)
        assert remote(net, BEDSIDE_REMOTE).last is not None


async def test_a_press_while_the_remote_is_unavailable_shows_once_it_is_back(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.publish("Bedside remote/availability", {"state": "offline"})

        def status() -> str | None:
            state = net.hub.registry.state(BEDSIDE_REMOTE)
            return None if state is None else state.status

        await until(lambda: status() == "offline")
        await net.z2m.publish("Bedside remote", {"action": "down_press"})
        await net.z2m.publish("Bedside remote/availability", {"state": "online"})

        await until(lambda: status() == "live")
        await until(lambda: remote(net, BEDSIDE_REMOTE).last is not None)
        last = remote(net, BEDSIDE_REMOTE).last
        assert last is not None and last.action == "down_press"


async def test_a_retained_action_is_not_pressed_again(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        # Zigbee2MQTT retains a device's last message, its action among it.
        await net.z2m.publish("Bedside remote", {"action": "on_press", "battery": 82}, retain=True)
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=BEDSIDE_REMOTE)

        await net.add()

        await until(lambda: remote(net, BEDSIDE_REMOTE).battery == 82)
        assert remote(net, BEDSIDE_REMOTE).last is None
        await net.z2m.publish("Bedside remote", {"action": "up_press"})
        await until(lambda: emitted(changes))
        assert emitted(changes) == [Pressed(action="up_press", endpoint=None)]


async def test_a_press_names_the_endpoint_its_action_ends_with(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=KITCHEN_REMOTE)
        await net.add()

        await net.z2m.publish("Kitchen switch", {"action": "single_left"})
        await net.z2m.publish("Kitchen switch", {"action": "double_both"})

        await until(lambda: len(emitted(changes)) >= 2)
        assert emitted(changes) == [
            Pressed(action="single_left", endpoint="left"),
            Pressed(action="double_both", endpoint=None),
        ]


# -- what an automation's event trigger reads --


async def test_the_catalog_lists_each_type_s_events_with_the_fields_a_trigger_matches(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        types = {info.id: info for info in net.zigbee.hub.catalog.types()}
        sensor_events = {event.id: event.schema for event in types["zigbee.sensor"].events}
        remote_events = {event.id: event.schema for event in types["zigbee.remote"].events}
        assert set(sensor_events) == {"zigbee.detected", "zigbee.cleared"}
        assert set(remote_events) == {"zigbee.pressed"}
        detected = sensor_events["zigbee.detected"]["properties"]
        pressed = remote_events["zigbee.pressed"]["properties"]
        assert isinstance(detected, dict) and "kind" in detected
        assert isinstance(pressed, dict) and {"action", "endpoint"} <= set(pressed)
