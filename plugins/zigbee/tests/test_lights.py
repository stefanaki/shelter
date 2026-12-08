from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter_core import Call, InvalidArguments, Range
from shelter_zigbee.entities.light import Light, LightFeatures, LightState
from shelter_zigbee.entities.switch import Switch, SwitchState
from z2m_double import fixture, payloads
from zigbee_home import Network, network, until

BULB = fixture("colour_bulb")
DIMMER = fixture("dimmer")
PLUG = fixture("metered_plug")
SWITCH = fixture("two_gang_switch")

BULB_LIGHT = f"zigbee.{BULB.ieee_address}-light"
DIMMER_LIGHT = f"zigbee.{DIMMER.ieee_address}-light"
PLUG_SWITCH = f"zigbee.{PLUG.ieee_address}-switch"
LEFT = f"zigbee.{SWITCH.ieee_address}-switch-left"
RIGHT = f"zigbee.{SWITCH.ieee_address}-switch-right"


def light(net: Network, entity_id: str) -> LightState:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, LightState), entity_id
    return state.value


def switch(net: Network, entity_id: str) -> SwitchState:
    state = net.hub.registry.state(entity_id)
    assert state is not None and isinstance(state.value, SwitchState), entity_id
    return state.value


# -- lights --


async def test_a_light_shows_its_state_in_shelters_units(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        bulb = light(net, BULB_LIGHT)
        assert bulb.on is True
        assert bulb.brightness == 71
        assert bulb.color_temp == 2732
        assert bulb.color is None
        assert bulb.color_temp_range == Range(min=2000, max=6536)
        assert bulb.power_on_behavior == "previous"
        assert "candle" in bulb.effects
        assert bulb.power_on_behaviors == ["off", "on", "toggle", "previous"]
        assert bulb.features == LightFeatures(brightness=True, color=True)
        info = net.hub.registry.info(BULB_LIGHT)
        assert info is not None and info.name == "Living room lamp"
        dimmer = light(net, DIMMER_LIGHT)
        assert (dimmer.on, dimmer.brightness, dimmer.color_temp) == (False, 100, None)
        assert dimmer.color_temp_range is None
        assert dimmer.features == LightFeatures(brightness=True, color=False)


async def test_a_light_in_colour_mode_shows_its_colour_and_no_temperature(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish(
            "Living room lamp", {"color_mode": "xy", "color": {"x": 0.64, "y": 0.33}}
        )
        await until(lambda: light(net, BULB_LIGHT).color == "#ff0000")
        assert light(net, BULB_LIGHT).color_temp is None

        await net.z2m.publish(
            "Living room lamp",
            {"color_mode": "hs", "color": {"hue": 120, "saturation": 100, "x": 0.3, "y": 0.6}},
        )
        await until(lambda: light(net, BULB_LIGHT).color == "#00ff00")


@pytest.mark.parametrize(
    ("args", "sent"),
    [
        ({"on": False}, {"state": "OFF"}),
        ({"brightness": 50, "transition": 2}, {"brightness": 127, "transition": 2}),
        ({"color_temp": 4000}, {"color_temp": 250}),
        ({"color_temp": 6536}, {"color_temp": 153}),
        ({"color": "#ff0000"}, {"color": {"hex": "#ff0000"}}),
        ({"effect": "candle"}, {"effect": "candle"}),
        ({"power_on_behavior": "off"}, {"power_on_behavior": "off"}),
    ],
)
async def test_set_sends_zigbees_units(
    tmp_path: Path, args: dict[str, JsonValue], sent: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(BULB_LIGHT, "zigbee.light.set", args)

        await until(lambda: net.z2m.sets)
        assert payloads(net.z2m.sets, "Living room lamp") == [sent]


@pytest.mark.parametrize(
    ("target", "args"),
    [
        (BULB_LIGHT, {"color_temp": 7000}),
        (BULB_LIGHT, {"color_temp": 1900}),
        (BULB_LIGHT, {"brightness": 101}),
        (BULB_LIGHT, {"effect": "dance"}),
        (BULB_LIGHT, {"transition": 1}),
        (BULB_LIGHT, {"color_temp": 0}),
        (DIMMER_LIGHT, {"color": "#ff0000"}),
        (DIMMER_LIGHT, {"color_temp": 3000}),
        (DIMMER_LIGHT, {"effect": "candle"}),
    ],
)
async def test_set_refuses_what_the_light_does_not_take(
    tmp_path: Path, target: str, args: dict[str, JsonValue]
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        with pytest.raises(InvalidArguments):
            await net.hub.call(target, "zigbee.light.set", args)
        assert net.z2m.sets == []


async def test_toggle_sends_the_devices_toggle(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(DIMMER_LIGHT, "zigbee.light.toggle")

        await until(lambda: net.z2m.sets)
        assert payloads(net.z2m.sets, "Hall bulb") == [{"state": "TOGGLE"}]


async def test_a_light_captures_its_state(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        lamp = _entity(net, BULB_LIGHT, Light)
        dimmer = _entity(net, DIMMER_LIGHT, Light)

        assert lamp.capture() == Call(
            target=BULB_LIGHT,
            op="zigbee.light.set",
            args={"on": True, "brightness": 71, "color_temp": 2732},
        )
        assert dimmer.capture() == Call(
            target=DIMMER_LIGHT, op="zigbee.light.set", args={"on": False}
        )


async def test_an_unavailable_device_makes_its_light_offline(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.z2m.publish("Hall bulb/availability", {"state": "offline"})

        def offline() -> bool:
            state = net.hub.registry.state(DIMMER_LIGHT)
            return state is not None and state.status == "offline"

        await until(offline)


async def test_a_renamed_device_keeps_its_light_under_the_new_name(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(f"zigbee.{BULB.ieee_address}", "zigbee.device.rename", {"name": "Lamp"})

        def renamed() -> bool:
            info = net.hub.registry.info(BULB_LIGHT)
            return info is not None and info.name == "Lamp"

        await until(renamed)
        await net.hub.call(BULB_LIGHT, "zigbee.light.set", {"on": True})
        await until(lambda: net.z2m.sets)
        assert payloads(net.z2m.sets, "Lamp") == [{"state": "ON"}]


async def test_a_removed_device_takes_its_light_with_it(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        await net.hub.call(
            f"zigbee.{BULB.ieee_address}", "zigbee.device.remove", {}, confirmed=True
        )

        await until(lambda: net.hub.registry.state(BULB_LIGHT) is None)


# -- switches --


async def test_a_two_gang_switch_gives_two_named_switches(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        assert switch(net, LEFT).on is True
        assert switch(net, RIGHT).on is False
        names = [net.hub.registry.info(i) for i in (LEFT, RIGHT)]
        assert [info.name for info in names if info] == [
            "Kitchen switch left",
            "Kitchen switch right",
        ]
        assert switch(net, LEFT).power is None

        await net.hub.call(RIGHT, "zigbee.switch.set", {"on": True})
        await net.hub.call(LEFT, "zigbee.switch.toggle")

        await until(lambda: len(net.z2m.sets) == 2)
        assert payloads(net.z2m.sets, "Kitchen switch") == [
            {"state_right": "ON"},
            {"state_left": "TOGGLE"},
        ]


async def test_a_metered_plug_is_a_switch_with_its_meter(tmp_path: Path) -> None:
    async with network(tmp_path) as net:
        await net.add()

        assert switch(net, PLUG_SWITCH) == SwitchState(
            on=True,
            power=412.5,
            energy=87.21,
            voltage=231.4,
            current=1.83,
            measured=["power", "energy"],
        )
        await net.z2m.publish("Washing machine", {"state": "OFF", "power": 0})
        await until(lambda: switch(net, PLUG_SWITCH).on is False)
        assert switch(net, PLUG_SWITCH).power == 0
        assert _entity(net, PLUG_SWITCH, Switch).capture() == Call(
            target=PLUG_SWITCH, op="zigbee.switch.set", args={"on": False}
        )


# -- the device's entity --


async def test_the_device_keeps_only_the_values_no_typed_entity_takes(
    tmp_path: Path,
) -> None:
    async with network(tmp_path) as net:
        await net.add()

        def properties(ieee_address: str) -> set[str]:
            state = net.device(ieee_address)
            return {v.expose.property or "" for v in [*state.config, *state.values]}

        assert properties(PLUG.ieee_address).isdisjoint(
            {"state", "power", "energy", "voltage", "current"}
        )
        assert {"overload_protection", "device_temperature"} <= properties(PLUG.ieee_address)
        bulb = properties(BULB.ieee_address)
        assert bulb.isdisjoint({"state", "brightness", "color_temp", "color", "effect"})
        assert "power_on_behavior" not in bulb
        assert {"color_temp_startup", "effect_speed"} <= bulb
        # A meter of two switches is the sensor's.
        kitchen = properties(SWITCH.ieee_address)
        assert kitchen.isdisjoint({"state_left", "state_right", "power", "energy"})
        assert "state" in net.device(PLUG.ieee_address).writable


def _entity[T](net: Network, entity_id: str, kind: type[T]) -> T:
    found = net.hub.registry.entity(entity_id)
    assert isinstance(found, kind), entity_id
    return found
