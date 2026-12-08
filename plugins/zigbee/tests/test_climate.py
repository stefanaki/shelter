import asyncio
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter_core import Call, InvalidArguments, Range, SeriesData
from shelter_zigbee.entities.climate import Climate, ClimateState, SetpointRange
from shelter_zigbee.entities.fan import FanState
from shelter_zigbee.entities.siren import SirenFeatures, SirenState
from z2m_double import Json, Recorded, fixture, payloads
from zigbee_home import START, WAIT, Network, network, sent, state_of, until

RADIATOR = fixture("radiator_valve")
SIREN = fixture("siren")
BEDROOM_CLIMATE = f"zigbee.{RADIATOR.ieee_address}-climate"
HALL_SIREN = f"zigbee.{SIREN.ieee_address}-siren"
FAN_IEEE = "0x00158d000100000e"
OUTDOOR_IEEE = "0x00158d000100000f"
OUTDOOR_SIREN = f"zigbee.{OUTDOOR_IEEE}-siren"
CEILING_FAN = f"zigbee.{FAN_IEEE}-fan"


def ceiling_fan() -> Recorded:
    """A fan with modes, as inventory 2.3 describes it: no fixture has one."""
    features: list[JsonValue] = [
        {
            "type": "binary",
            "name": "state",
            "property": "fan_state",
            "access": 7,
            "value_on": "ON",
            "value_off": "OFF",
        },
        {
            "type": "enum",
            "name": "mode",
            "property": "fan_mode",
            "access": 7,
            "values": ["off", "low", "medium", "high", "auto"],
        },
    ]
    device: Json = {
        "ieee_address": FAN_IEEE,
        "friendly_name": "Ceiling fan",
        "type": "Router",
        "supported": True,
        "interview_state": "SUCCESSFUL",
        "definition": {
            "model": "FAN-1",
            "vendor": "Fans",
            "description": "Ceiling fan",
            "exposes": [{"type": "fan", "features": features}],
        },
    }
    return Recorded("ceiling_fan", device, {"fan_state": "ON", "fan_mode": "low"})


# -- climates --


async def test_a_climate_shows_its_temperature_setpoint_and_modes(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        climate = state_of(net, BEDROOM_CLIMATE, ClimateState)
        assert (climate.local_temperature, climate.heating_setpoint) == (19.5, 21)
        assert (climate.system_mode, climate.running_state) == ("heat", "heat")
        assert climate.valve_position == 40
        assert climate.cooling_setpoint is None
        assert climate.heating_range == SetpointRange(min=5, max=35, step=0.5)
        assert climate.system_modes == ["heat"]
        assert climate.measured == ["local_temperature"]
        found = net.hub.registry.entity(BEDROOM_CLIMATE)
        assert isinstance(found, Climate)
        assert found.capture() == Call(
            target=BEDROOM_CLIMATE,
            op="zigbee.climate.set",
            args={"heating_setpoint": 21, "system_mode": "heat"},
        )


async def test_a_climate_sets_its_setpoint_and_mode(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(
            BEDROOM_CLIMATE, "zigbee.climate.set", {"heating_setpoint": 22.5, "system_mode": "heat"}
        )

        assert await sent(net, "Bedroom radiator") == [
            {"occupied_heating_setpoint": 22.5, "system_mode": "heat"}
        ]


@pytest.mark.parametrize(
    "args",
    [
        {"heating_setpoint": 36},
        {"heating_setpoint": 4.5},
        {"cooling_setpoint": 24},
        {"system_mode": "cool"},
        {"preset": "eco"},
        {},
    ],
)
async def test_a_climate_refuses_a_setpoint_outside_its_range_and_what_it_lacks(
    tmp_path: Path, args: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(BEDROOM_CLIMATE, "zigbee.climate.set", args)
        assert net.z2m.sets == []


async def test_a_climate_keeps_the_history_of_its_temperature(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish("Bedroom radiator", {"local_temperature": 20.0})

        async with asyncio.timeout(WAIT):
            while not (found := await history(net)).times:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        assert (found.unit, found.times, found.series[0].values) == ("°C", [START], [20.0])


async def history(net: Network) -> SeriesData:
    found = await net.hub.call(
        BEDROOM_CLIMATE, "zigbee.climate.history", {"field": "local_temperature", "since": 0}
    )
    assert isinstance(found, SeriesData)
    return found


# -- fans --


async def test_a_fan_shows_its_mode_and_sets_it(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.join(ceiling_fan())
        await until(lambda: net.hub.registry.state(CEILING_FAN) is not None)

        fan = state_of(net, CEILING_FAN, FanState)
        assert (fan.on, fan.mode, fan.speed, fan.speed_range) == (True, "low", None, None)
        assert fan.modes == ["off", "low", "medium", "high", "auto"]

        await net.hub.call(CEILING_FAN, "zigbee.fan.set", {"on": True, "mode": "high"})

        assert await sent(net, "Ceiling fan") == [{"fan_state": "ON", "fan_mode": "high"}]
        with pytest.raises(InvalidArguments):
            await net.hub.call(CEILING_FAN, "zigbee.fan.set", {"mode": "turbo"})
        with pytest.raises(InvalidArguments):
            await net.hub.call(CEILING_FAN, "zigbee.fan.set", {"speed": 10})


async def test_a_fan_with_a_speed_takes_one_within_its_range(tmp_path: Path) -> None:
    fan = ceiling_fan()
    definition = fan.device["definition"]
    assert isinstance(definition, dict)
    speed: Json = {
        "type": "numeric",
        "name": "speed",
        "property": "speed",
        "access": 7,
        "value_min": 1,
        "value_max": 254,
    }
    state: Json = {
        "type": "binary",
        "name": "state",
        "property": "fan_state",
        "access": 7,
        "value_on": "ON",
        "value_off": "OFF",
    }
    definition["exposes"] = [{"type": "fan", "features": [state, speed]}]
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.join(Recorded(fan.name, fan.device, {"fan_state": "ON", "speed": 100}))
        await until(lambda: net.hub.registry.state(CEILING_FAN) is not None)
        assert state_of(net, CEILING_FAN, FanState).speed_range == Range(min=1, max=254)

        with pytest.raises(InvalidArguments):
            await net.hub.call(CEILING_FAN, "zigbee.fan.set", {"speed": 255})
        await net.hub.call(CEILING_FAN, "zigbee.fan.set", {"speed": 200})

        assert await sent(net, "Ceiling fan") == [{"speed": 200}]


# -- sirens --


async def test_a_siren_sounds_for_some_seconds_and_stops(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        assert state_of(net, HALL_SIREN, SirenState) == SirenState(
            modes=["emergency"],
            levels=[],
            strobe_levels=[],
            strobe_duty_cycle_range=Range(min=0, max=10),
            seconds_range=Range(min=1, max=240),
            max_duration=240,
            features=SirenFeatures(strobe=True),
        )

        await net.hub.call(
            HALL_SIREN,
            "zigbee.siren.alarm",
            {"seconds": 30, "strobe": True, "strobe_duty_cycle": 4},
        )

        assert state_of(net, HALL_SIREN, SirenState).alarm_until == START + 30
        await net.hub.call(HALL_SIREN, "zigbee.siren.stop")
        assert state_of(net, HALL_SIREN, SirenState).alarm_until is None
        await until(lambda: len(payloads(net.z2m.sets, "Hall siren")) >= 2)
        assert await sent(net, "Hall siren") == [
            {
                "warning": {
                    "mode": "emergency",
                    "duration": 30,
                    "strobe": True,
                    "strobe_duty_cycle": 4,
                }
            },
            {"warning": {"mode": "stop"}},
        ]


async def test_a_siren_s_max_duration_caps_its_seconds(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        with pytest.raises(InvalidArguments):
            await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 241})

        await net.z2m.publish("Hall siren", {"max_duration": 60})
        await until(lambda: state_of(net, HALL_SIREN, SirenState).max_duration == 60)
        assert state_of(net, HALL_SIREN, SirenState).seconds_range == Range(min=1, max=60)
        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 60})

        assert state_of(net, HALL_SIREN, SirenState).seconds_range == Range(min=1, max=60)
        with pytest.raises(InvalidArguments):
            await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 61})


async def test_a_max_duration_of_zero_caps_no_alarm(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish("Hall siren", {"max_duration": 0})

        await until(lambda: state_of(net, HALL_SIREN, SirenState).max_duration == 0)
        assert state_of(net, HALL_SIREN, SirenState).seconds_range == Range(min=1, max=65535)


async def test_a_siren_goes_quiet_when_its_seconds_run_out(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 30})
        await until(lambda: net.clock.sleeping == [START + 30])
        net.clock.move_to(START + 29)
        await asyncio.sleep(0)  # a timer that woke early would run now
        assert state_of(net, HALL_SIREN, SirenState).alarm_until == START + 30
        net.clock.move_to(START + 30)

        await until(lambda: state_of(net, HALL_SIREN, SirenState).alarm_until is None)
        assert net.clock.sleeping == []


async def test_a_later_alarm_replaces_the_timer_of_an_earlier_one(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 30})
        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 60})

        await until(lambda: net.clock.sleeping == [START + 60])
        net.clock.move_to(START + 45)
        await asyncio.sleep(0)  # a timer that woke early would run now
        assert state_of(net, HALL_SIREN, SirenState).alarm_until == START + 60
        net.clock.move_to(START + 60)
        await until(lambda: state_of(net, HALL_SIREN, SirenState).alarm_until is None)


async def test_a_stop_ends_the_alarm_s_timer(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 240})
        await until(lambda: net.clock.sleeping == [START + 240])

        await net.hub.call(HALL_SIREN, "zigbee.siren.stop")

        await until(lambda: net.clock.sleeping == [])


async def test_a_siren_that_leaves_ends_its_timer(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 30})
        await until(lambda: net.clock.sleeping == [START + 30])

        await net.z2m.leave(SIREN.ieee_address)

        await until(lambda: net.clock.sleeping == [])


async def test_a_stop_of_the_connection_ends_the_timer_and_a_start_finds_the_siren_quiet(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 30})
        await until(lambda: net.clock.sleeping == [START + 30])

        await net.hub.supervisor.set_enabled("zigbee", False)
        await until(lambda: net.clock.sleeping == [])
        await net.hub.supervisor.set_enabled("zigbee", True)
        await net.hub.until_status("zigbee", "running")

        await until(lambda: net.hub.registry.state(HALL_SIREN) is not None)
        assert state_of(net, HALL_SIREN, SirenState).alarm_until is None


def outdoor_siren() -> Recorded:
    """A siren with every part of a warning that inventory 3.3 names: modes, levels, a strobe
    with its level and duty cycle, and a duration bounded at 30 minutes."""
    levels: list[JsonValue] = ["low", "medium", "high", "very_high"]
    features: list[JsonValue] = [
        {
            "type": "enum",
            "name": "mode",
            "property": "mode",
            "access": 2,
            "values": ["stop", "burglar", "fire", "emergency"],
        },
        {"type": "enum", "name": "level", "property": "level", "access": 2, "values": levels},
        {
            "type": "binary",
            "name": "strobe",
            "property": "strobe",
            "access": 2,
            "value_on": True,
            "value_off": False,
        },
        {
            "type": "enum",
            "name": "strobe_level",
            "property": "strobe_level",
            "access": 2,
            "values": levels,
        },
        {
            "type": "numeric",
            "name": "strobe_duty_cycle",
            "property": "strobe_duty_cycle",
            "access": 2,
            "value_min": 0,
            "value_max": 10,
        },
        {
            "type": "numeric",
            "name": "duration",
            "property": "duration",
            "access": 2,
            "unit": "s",
            "value_min": 0,
            "value_max": 1800,
        },
    ]
    warning: Json = {
        "type": "composite",
        "name": "warning",
        "property": "warning",
        "access": 2,
        "features": features,
    }
    device: Json = {
        "ieee_address": OUTDOOR_IEEE,
        "friendly_name": "Outdoor siren",
        "type": "Router",
        "supported": True,
        "interview_state": "SUCCESSFUL",
        "definition": {
            "model": "SIREN-1",
            "vendor": "Sirens",
            "description": "Outdoor siren",
            "exposes": [warning],
        },
    }
    return Recorded("outdoor_siren", device, {})


async def test_a_siren_sounds_at_the_level_and_strobe_it_takes(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.join(outdoor_siren())
        await until(lambda: net.hub.registry.state(OUTDOOR_SIREN) is not None)

        siren = state_of(net, OUTDOOR_SIREN, SirenState)
        assert siren.modes == ["burglar", "fire", "emergency"]
        assert siren.levels == siren.strobe_levels == ["low", "medium", "high", "very_high"]
        assert siren.seconds_range == Range(min=1, max=1800)

        await net.hub.call(
            OUTDOOR_SIREN,
            "zigbee.siren.alarm",
            {"seconds": 600, "level": "high", "strobe": True, "strobe_level": "low"},
        )

        assert await sent(net, "Outdoor siren") == [
            {
                "warning": {
                    "mode": "burglar",
                    "duration": 600,
                    "level": "high",
                    "strobe": True,
                    "strobe_level": "low",
                }
            }
        ]
        with pytest.raises(InvalidArguments):
            await net.hub.call(OUTDOOR_SIREN, "zigbee.siren.alarm", {"seconds": 1801})


@pytest.mark.parametrize(
    "args",
    [
        {"seconds": 10, "level": "high"},
        {"seconds": 10, "mode": "fire"},
        {"seconds": 0},
        {"seconds": 10, "strobe_level": "low"},
        {"seconds": 10, "strobe_duty_cycle": 11},
    ],
)
async def test_a_siren_refuses_what_it_lacks(tmp_path: Path, args: dict[str, JsonValue]) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", args)
        assert net.z2m.sets == []


async def test_an_offline_siren_stays_offline_when_told_to_sound(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await net.z2m.publish("Hall siren/availability", {"state": "offline"})
        await until(lambda: status(net, HALL_SIREN) == "offline")

        await net.hub.call(HALL_SIREN, "zigbee.siren.alarm", {"seconds": 30})
        assert status(net, HALL_SIREN) == "offline"
        await net.z2m.publish("Hall siren/availability", {"state": "online"})

        await until(lambda: status(net, HALL_SIREN) == "live")
        assert state_of(net, HALL_SIREN, SirenState).alarm_until == START + 30


def status(net: Network, entity_id: str) -> str | None:
    state = net.hub.registry.state(entity_id)
    return state.status if state is not None else None
