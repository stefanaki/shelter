from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter_core import (
    Call,
    Change,
    ConfirmationRequired,
    EventEmitted,
    InvalidArguments,
    PermissionDenied,
)
from shelter_zigbee.entities.cover import Cover, CoverFeatures, CoverState
from shelter_zigbee.entities.lock import RECENT, Lock, LockAction, LockChanged, LockState
from shelter_zigbee.entities.valve import Valve, ValveFeatures, ValveState
from supervision import GUEST
from z2m_double import Json, Recorded, fixture, payloads
from zigbee_home import entity_of, network, sent, state_of, until

BLIND = fixture("blind")
LOCK = fixture("lock")
VALVE = fixture("water_valve")
BLIND_COVER = f"zigbee.{BLIND.ieee_address}-cover"
DOOR_LOCK = f"zigbee.{LOCK.ieee_address}-lock"
GARDEN_VALVE = f"zigbee.{VALVE.ieee_address}-valve"
MAINS_IEEE = "0x00158d0001000010"
MAINS_VALVE = f"zigbee.{MAINS_IEEE}-valve"


# -- covers --


async def test_a_cover_is_open_closed_or_stopped(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert state_of(net, BLIND_COVER, CoverState) == CoverState(
            state="open", position=100, features=CoverFeatures(position=True, tilt=False)
        )

        await net.z2m.publish("Bedroom blind", {"state": "CLOSE", "position": 0})
        await until(lambda: state_of(net, BLIND_COVER, CoverState).state == "closed")
        await net.z2m.publish("Bedroom blind", {"state": "STOP", "position": 40})
        await until(lambda: state_of(net, BLIND_COVER, CoverState).state == "stopped")

        assert state_of(net, BLIND_COVER, CoverState).position == 40
        assert entity_of(net, BLIND_COVER, Cover).capture() == Call(
            target=BLIND_COVER, op="zigbee.cover.set", args={"position": 40}
        )


@pytest.mark.parametrize(
    ("op", "args", "expected"),
    [
        ("open", {}, {"state": "OPEN"}),
        ("close", {}, {"state": "CLOSE"}),
        ("stop", {}, {"state": "STOP"}),
        ("set", {"position": 30}, {"position": 30}),
    ],
)
async def test_each_cover_operation_sends_its_request(
    tmp_path: Path, op: str, args: dict[str, JsonValue], expected: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(BLIND_COVER, f"zigbee.cover.{op}", args)

        assert await sent(net, "Bedroom blind") == [expected]


@pytest.mark.parametrize("args", [{"tilt": 20}, {"position": 101}, {}])
async def test_a_cover_refuses_what_it_does_not_take(
    tmp_path: Path, args: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(BLIND_COVER, "zigbee.cover.set", args)
        assert net.z2m.sets == []


# -- locks --


async def test_a_lock_shows_whether_it_is_locked(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert state_of(net, DOOR_LOCK, LockState) == LockState(
            locked=True, lock_state="locked", door_state=None, recent=[]
        )

        await net.z2m.publish("Front door", {"state": "UNLOCK", "lock_state": "unlocked"})

        await until(lambda: state_of(net, DOOR_LOCK, LockState).locked is False)
        assert entity_of(net, DOOR_LOCK, Lock).capture() is None


async def test_lock_sends_lock_and_unlock_asks_for_confirmation(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(DOOR_LOCK, "zigbee.lock.lock")
        with pytest.raises(ConfirmationRequired):
            await net.hub.call(DOOR_LOCK, "zigbee.lock.unlock")
        await net.hub.call(DOOR_LOCK, "zigbee.lock.unlock", confirmed=True)

        await until(lambda: len(payloads(net.z2m.sets, "Front door")) >= 2)
        assert await sent(net, "Front door") == [{"state": "LOCK"}, {"state": "UNLOCK"}]
        assert entity_of(net, DOOR_LOCK, Lock).capture() == Call(
            target=DOOR_LOCK, op="zigbee.lock.lock", args={}
        )


async def test_a_guest_may_lock_but_not_unlock(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(DOOR_LOCK, "zigbee.lock.lock", caller=GUEST)
        with pytest.raises(PermissionDenied):
            await net.hub.call(DOOR_LOCK, "zigbee.lock.unlock", caller=GUEST, confirmed=True)

        assert await sent(net, "Front door") == [{"state": "LOCK"}]


async def test_a_lock_s_pin_codes_go_through_the_device(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        code: dict[str, JsonValue] = {"user": 1, "user_type": "unrestricted", "pin_code": 1234}

        await net.hub.call(
            f"zigbee.{LOCK.ieee_address}",
            "zigbee.device.set_value",
            {"property": "pin_code", "value": code},
        )

        assert await sent(net, "Front door") == [{"pin_code": code}]


async def test_a_lock_emits_lock_changed_once_per_action_and_not_for_a_retained_one(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.z2m.publish("Front door", {"state": "LOCK", "action": "manual_lock"}, retain=True)
        changes: list[Change] = []
        net.hub.registry.watch(changes.append, entity=DOOR_LOCK)
        await net.add()

        await net.z2m.publish(
            "Front door",
            {
                "state": "UNLOCK",
                "action": "unlock",
                "action_source_name": "keypad",
                "action_user": 3,
            },
        )
        await net.z2m.publish("Front door", {"state": "UNLOCK", "battery": 63})

        await until(lambda: state_of(net, DOOR_LOCK, LockState).locked is False)
        await until(lambda: any(isinstance(c, EventEmitted) for c in changes))
        events = [c.event for c in changes if isinstance(c, EventEmitted)]
        assert events == [LockChanged(action="unlock", source="keypad", user=3)]


async def test_a_lock_keeps_its_recent_actions_newest_first(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.z2m.publish("Front door", {"state": "LOCK", "action": "manual_lock"}, retain=True)
        await net.add()
        assert state_of(net, DOOR_LOCK, LockState).recent == []

        net.clock.now += 30
        await net.z2m.publish(
            "Front door",
            {
                "state": "UNLOCK",
                "action": "unlock",
                "action_source_name": "keypad",
                "action_user": RECENT,
            },
        )
        # Each action names another user, so the list's order shows.
        for user in range(RECENT):
            await net.z2m.publish(
                "Front door", {"state": "LOCK", "action": "lock", "action_user": user}
            )

        def newest() -> int | None:
            recent = state_of(net, DOOR_LOCK, LockState).recent
            return recent[0].user if recent else None

        await until(lambda: newest() == RECENT - 1)
        recent = state_of(net, DOOR_LOCK, LockState).recent
        assert [a.user for a in recent] == list(reversed(range(RECENT)))
        assert recent[0] == LockAction(
            action="lock", source=None, user=RECENT - 1, at=net.clock.now
        )


async def test_a_lock_keeps_an_action_that_came_with_who_and_how(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        net.clock.now += 5

        await net.z2m.publish(
            "Front door",
            {"state": "UNLOCK", "action": "unlock", "action_source_name": "rfid", "action_user": 2},
        )

        await until(lambda: state_of(net, DOOR_LOCK, LockState).recent != [])
        assert state_of(net, DOOR_LOCK, LockState).recent == [
            LockAction(action="unlock", source="rfid", user=2, at=net.clock.now)
        ]


# -- valves --


async def test_a_valve_shows_whether_it_is_open(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert state_of(net, GARDEN_VALVE, ValveState) == ValveState(
            open=False, position=0, features=ValveFeatures(position=True, dry=False)
        )

        await net.z2m.publish("Garden valve", {"state": "OPEN", "position": 50})

        await until(lambda: state_of(net, GARDEN_VALVE, ValveState).open is True)
        assert entity_of(net, GARDEN_VALVE, Valve).capture() == Call(
            target=GARDEN_VALVE, op="zigbee.valve.set", args={"open": True}
        )


async def test_a_valve_that_reports_itself_says_so_and_when_it_runs_dry(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.join(mains_valve())
        await until(lambda: net.hub.registry.state(MAINS_VALVE) is not None)

        assert state_of(net, MAINS_VALVE, ValveState) == ValveState(
            open=True, dry=True, features=ValveFeatures(position=False, dry=True)
        )
        with pytest.raises(InvalidArguments):
            await net.hub.call(MAINS_VALVE, "zigbee.valve.set", {"position": 50})


def mains_valve() -> Recorded:
    """A valve with the presets of inventory 3.15 but the position: it reports its own state
    and a water shortage. No fixture has one. It was told to close, but it is still open."""
    exposes: list[JsonValue] = [
        {
            "type": "binary",
            "name": "state",
            "property": "state",
            "access": 7,
            "value_on": "OPEN",
            "value_off": "CLOSE",
        },
        {
            "type": "binary",
            "name": "valve_state",
            "property": "valve_state",
            "access": 1,
            "value_on": "OPEN",
            "value_off": "CLOSED",
        },
        {
            "type": "binary",
            "name": "dry",
            "property": "dry",
            "access": 1,
            "value_on": True,
            "value_off": False,
        },
    ]
    device: Json = {
        "ieee_address": MAINS_IEEE,
        "friendly_name": "Mains valve",
        "type": "Router",
        "supported": True,
        "interview_state": "SUCCESSFUL",
        "definition": {
            "model": "VALVE-1",
            "vendor": "Valves",
            "description": "Water valve",
            "exposes": exposes,
        },
    }
    return Recorded("mains_valve", device, {"state": "CLOSE", "valve_state": "OPEN", "dry": True})


@pytest.mark.parametrize(
    ("args", "expected"),
    [
        ({"open": True}, {"state": "OPEN"}),
        ({"open": False, "position": 0}, {"state": "CLOSE", "position": 0}),
        ({"position": 60}, {"position": 60}),
    ],
)
async def test_a_valve_sends_its_request(
    tmp_path: Path, args: dict[str, JsonValue], expected: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(GARDEN_VALVE, "zigbee.valve.set", args)

        assert await sent(net, "Garden valve") == [expected]


# -- what leaves the device --


@pytest.mark.parametrize(
    ("name", "taken"),
    [
        ("blind", {"state", "position"}),
        ("lock", {"state", "lock_state", "action", "action_source_name", "action_user"}),
        ("water_valve", {"state", "position"}),
        ("radiator_valve", {"local_temperature", "occupied_heating_setpoint", "system_mode"}),
        ("siren", {"warning"}),
    ],
)
async def test_a_typed_entity_s_values_leave_the_device_entity(
    tmp_path: Path, name: str, taken: set[str]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        device = net.device(fixture(name).ieee_address)

        assert taken.isdisjoint(v.expose.property for v in [*device.config, *device.values])
