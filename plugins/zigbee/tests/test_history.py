import asyncio
from collections.abc import Callable
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter_core import InvalidArguments, Series, SeriesData
from shelter_zigbee.entities.sensor import SensorState
from shelter_zigbee.entities.switch import SwitchState
from z2m_double import fixture
from zigbee_home import PORT, START, WAIT, Network, network, until

MOTION = fixture("motion_sensor")
PLUG = fixture("metered_plug")
MOTION_SENSOR = f"zigbee.{MOTION.ieee_address}-sensor"
PLUG_SWITCH = f"zigbee.{PLUG.ieee_address}-switch"
MINUTE = 60.0
DAY = 86400.0


async def history(net: Network, entity_id: str, **args: JsonValue) -> SeriesData:
    op = "zigbee.sensor.history" if entity_id.endswith("sensor") else "zigbee.switch.history"
    found = await net.hub.call(entity_id, op, args)
    assert isinstance(found, SeriesData)
    return found


async def until_history(
    net: Network, entity_id: str, field: str, done: Callable[[SeriesData], bool]
) -> SeriesData:
    """The field's whole history once `done` holds for it."""
    async with asyncio.timeout(WAIT):
        while not done(found := await history(net, entity_id, field=field, since=0)):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return found


async def until_points(net: Network, entity_id: str, field: str, count: int) -> SeriesData:
    return await until_history(net, entity_id, field, lambda found: len(found.times) >= count)


async def send(net: Network, **readings: float) -> None:
    """A message of the motion sensor, handled at the clock's time now. Each reading differs
    from the one before, so the state shows when it is handled."""
    await net.z2m.publish("Hall motion", {**readings})

    def shown() -> bool:
        state = net.hub.registry.state(MOTION_SENSOR)
        if state is None or not isinstance(state.value, SensorState):
            return False
        return readings.items() <= state.value.model_dump().items()

    await until(shown)


def switch_power(net: Network) -> float | None:
    state = net.hub.registry.state(PLUG_SWITCH)
    return state.value.power if state is not None and isinstance(state.value, SwitchState) else None


async def restart(net: Network) -> None:
    await net.hub.supervisor.set_enabled("zigbee", False)
    await net.hub.supervisor.set_enabled("zigbee", True)
    await net.hub.until_status("zigbee", "running")
    # Its link is back, and so is what it hears.
    await net.hub.until_health("zigbee", lambda health: health.level == "ok")


async def test_history_returns_the_stored_points_of_a_field_over_a_range(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await send(net, temperature=20.0, illuminance=100)
        await until_points(net, MOTION_SENSOR, "temperature", 1)
        net.clock.now = START + 5 * MINUTE
        await send(net, temperature=21.5)
        await until_points(net, MOTION_SENSOR, "temperature", 2)

        found = await history(
            net, MOTION_SENSOR, field="temperature", since=START, until=START + 5 * MINUTE
        )

        assert found == SeriesData(
            unit="°C", times=[START], series=[Series(name="Hall motion", values=[20.0])]
        )
        everything = await history(net, MOTION_SENSOR, field="temperature", since=START)
        assert everything.times == [START, START + 5 * MINUTE]
        assert everything.series[0].values == [20.0, 21.5]
        light = await history(net, MOTION_SENSOR, field="illuminance", since=START)
        assert (light.unit, light.series[0].values) == ("lx", [100])


async def test_a_switch_keeps_the_history_of_its_meter(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await until(lambda: switch_power(net) == 412.5)
        # The retained state shows; a minute later the plug sends a new one.
        net.clock.now = START + MINUTE

        await net.z2m.publish("Washing machine", {"power": 100.0, "energy": 87.3})

        power = await until_points(net, PLUG_SWITCH, "power", 1)
        # A retained message is the last state, of an unknown time: it stores nothing.
        assert (power.unit, power.times, power.series[0].values) == (
            "W",
            [START + MINUTE],
            [100.0],
        )


async def test_a_chatty_sensor_stores_at_most_one_point_per_field_every_5_minutes(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await send(net, temperature=20.0, illuminance=100)
        for seconds, temperature in ((60, 20.5), (180, 20.6), (299, 20.7), (300, 20.8)):
            net.clock.now = START + seconds
            await send(net, temperature=temperature, illuminance=90)

        found = await until_points(net, MOTION_SENSOR, "temperature", 2)
        # The writes are in order: the last one stored means the others were seen.
        assert found.times == [START, START + 300]
        assert found.series[0].values == [20.0, 20.8]
        light = await until_points(net, MOTION_SENSOR, "illuminance", 2)
        assert light.times == [START, START + 300]


async def test_a_restart_keeps_to_the_5_minutes(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()
        await send(net, temperature=20.0)
        await until_points(net, MOTION_SENSOR, "temperature", 1)
        net.clock.now = START + 2 * MINUTE

        await restart(net)
        await send(net, temperature=25.0)
        net.clock.now = START + 5 * MINUTE
        await send(net, temperature=26.0)

        found = await until_points(net, MOTION_SENSOR, "temperature", 2)
        assert found.series[0].values == [20.0, 26.0]


async def test_the_daily_job_deletes_readings_older_than_the_history_days(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add({"adapter_port": PORT, "history_days": 30})
        await send(net, temperature=20.0)
        await until_points(net, MOTION_SENSOR, "temperature", 1)
        net.clock.now = START + 29 * DAY
        await send(net, temperature=19.0)
        await until_points(net, MOTION_SENSOR, "temperature", 2)
        net.clock.now = START + 31 * DAY

        # The job runs at each start, then once a day.
        await restart(net)
        await send(net, temperature=18.0)

        kept = [START + 29 * DAY, START + 31 * DAY]
        await until_history(net, MOTION_SENSOR, "temperature", lambda found: found.times == kept)


async def test_history_refuses_a_field_the_entity_does_not_measure(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await history(net, MOTION_SENSOR, field="humidity", since=START)
        with pytest.raises(InvalidArguments):
            await history(net, MOTION_SENSOR, field="occupancy", since=START)
