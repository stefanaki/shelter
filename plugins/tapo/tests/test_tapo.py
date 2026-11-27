"""The tapo plugin in a real hub, against a double of python-kasa: `Discover` and the
devices it finds. The plugin's own kasa code runs for real."""

import asyncio
import logging
from pathlib import Path

import pytest
from kasa import DeviceType
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter_core import (
    Call,
    Caller,
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
    Range,
)
from shelter_tapo import PLUGIN
from shelter_tapo.kasa_light import hex_to_hs, hs_to_hex
from shelter_tapo.light import Light, LightFeatures, LightState
from tapo_home import (
    ACCOUNT,
    GUEST,
    OTHER,
    OWNER,
    Home,
    Lamp,
    call,
    failed,
    name,
    restarted,
    settled,
    started,
    status,
    until,
    until_health,
)

BULB, STRIP = "tapo.l530_000001", "tapo.l900_000002"
SET, TOGGLE = "tapo.light.set", "tapo.light.toggle"
DOING = {"on", "brightness", "color", "color_temp", "effect"}


def light(hub: Hub, entity_id: str) -> LightState:
    state = hub.registry.state(entity_id)
    assert state is not None
    assert state.status == "live"
    assert isinstance(state.value, LightState)
    return state.value


def doing(
    on: bool,
    brightness: int | None = None,
    color: str | None = None,
    color_temp: int | None = None,
    effect: str | None = None,
) -> dict[str, object]:
    return {
        "on": on,
        "brightness": brightness,
        "color": color,
        "color_temp": color_temp,
        "effect": effect,
    }


def now(hub: Hub, entity_id: str) -> dict[str, object]:
    """What the light does."""
    return light(hub, entity_id).model_dump(include=DOING)


async def set_light(hub: Hub, entity_id: str, caller: Caller = OWNER, **args: JsonValue) -> None:
    await call(hub, entity_id, SET, caller, **args)


class TestStart:
    async def test_each_light_found_is_an_entity_with_its_facts(self, hub: Hub) -> None:
        await started(hub)

        info = hub.registry.info(STRIP)
        assert info is not None
        assert (info.types, info.name, info.guests) == (("tapo.light",), "Strip", True)
        assert light(hub, STRIP) == LightState(
            on=False,
            brightness=60,
            color_temp=2700,
            brightness_range=Range(min=0, max=100),
            color_temp_range=Range(min=2500, max=9000),
            effects=["Aurora", "Sunset"],
            features=LightFeatures(color=True),
        )
        assert name(hub, BULB) == "Bulb"
        assert now(hub, BULB) == doing(on=False, brightness=60, color_temp=2700)

    async def test_a_light_broadcast_misses_is_found_at_a_given_host(
        self, hub: Hub, home: Home
    ) -> None:
        home.missed = {home.strip.host}
        await started(hub)
        assert hub.registry.state(STRIP) is None

        await hub.supervisor.change("tapo", {**ACCOUNT, "hosts": [home.strip.host]})

        assert (await settled(hub)).status == "running"
        assert light(hub, STRIP).on is False
        assert light(hub, BULB).on is False

    async def test_a_bulb_without_color_has_no_color_facts(self, hub: Hub, home: Home) -> None:
        home.bulb.colors, home.bulb.effects, home.bulb.temp_range = False, (), None
        await started(hub)

        assert light(hub, BULB) == LightState(
            on=False,
            brightness=60,
            brightness_range=Range(min=0, max=100),
            features=LightFeatures(color=False),
        )

    async def test_the_colour_presets_are_the_light_s_colours(self, hub: Hub, home: Home) -> None:
        # Red, a repeat of it, a white preset and a brightness-only preset.
        home.bulb.presets = ((0, 100, 0), (0, 100, None), (30, 0, 2700), (None, None, None))
        await started(hub)

        assert light(hub, BULB).colors == ["#ff0000"]

    async def test_a_device_that_is_neither_a_light_nor_a_plug_is_left_out(
        self, hub: Hub, home: Home
    ) -> None:
        camera = Lamp(
            "C200",
            "00:00:00:00:00:09",
            "192.0.2.19",
            "Camera",
            light=False,
            device_type=DeviceType.Camera,
        )
        home.lamps.append(camera)
        await started(hub)

        assert hub.registry.state("tapo.c200_000009") is None
        assert camera.disconnects == 1
        # Rediscovery does not log in to it again.
        await home.connection().rediscover()
        assert camera.requests == [("update", {})]

    async def test_two_accounts_each_get_their_own_lights(
        self, hub: Hub, home: Home, caplog: pytest.LogCaptureFixture
    ) -> None:
        caplog.set_level(logging.DEBUG)
        home.bulb.account = "me@example.com"
        home.strip.account = "other@example.com"
        await started(hub)
        other = await started(hub, OTHER)

        assert light(hub, BULB).on is False
        assert light(hub, f"{other}.l900_000002").on is False
        assert hub.registry.state(STRIP) is None
        assert hub.registry.state(f"{other}.l530_000001") is None
        assert home.strip.disconnects == 1  # refused, then let go
        # The other account's light is not worth a warning.
        assert [r.levelno for r in caplog.records if "not this account's" in r.message] == [
            logging.DEBUG,
            logging.DEBUG,
        ]

    async def test_a_known_light_that_refuses_the_login_is_a_warning(
        self, hub: Hub, home: Home, caplog: pytest.LogCaptureFixture
    ) -> None:
        await started(hub)

        def other_account() -> None:
            home.strip.account = "other@example.com"

        await restarted(hub, other_account)

        assert status(hub, STRIP) == "offline"
        (warning,) = (r for r in caplog.records if "now refuses this login" in r.message)
        assert warning.levelno == logging.WARNING
        assert warning.message.startswith("L900 at 192.0.2.11 now refuses this login")

    async def test_a_light_renamed_in_the_app_takes_its_new_name_at_the_next_start(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        def renamed() -> None:
            home.strip.alias = "Shelf"

        await restarted(hub, renamed)

        assert name(hub, STRIP) == "Shelf"

    async def test_no_lights_fails_the_start_with_the_setup_help(
        self, hub: Hub, home: Home
    ) -> None:
        home.lamps = []

        problem = await failed(hub)

        assert "no Tapo lights or plugs found" in problem
        assert "Third-Party Compatibility" in problem

    async def test_lights_that_refuse_the_login_fail_the_start(self, hub: Hub, home: Home) -> None:
        for lamp in home.lamps:
            lamp.account = "someone@example.com"

        problem = await failed(hub)

        assert "L530 at 192.0.2.10, L900 at 192.0.2.11 refused this login" in problem
        assert "Third-Party Compatibility" in problem
        assert (home.bulb.disconnects, home.strip.disconnects) == (1, 1)

    async def test_a_start_stopped_during_a_login_disconnects_every_device(
        self, hub: Hub, home: Home
    ) -> None:
        home.bulb.hangs = True
        await hub.supervisor.add("tapo", ACCOUNT)
        await until(lambda: home.bulb.requests and home.strip.requests)

        await hub.supervisor.set_enabled("tapo", False)

        await until(lambda: (home.bulb.disconnects, home.strip.disconnects) == (1, 1))

    async def test_an_address_that_is_not_one_is_refused(self, hub: Hub) -> None:
        with pytest.raises(InvalidArguments):
            await hub.supervisor.add("tapo", {**ACCOUNT, "hosts": ["192.0.2"]})

    async def test_stop_disconnects_every_light(self, hub: Hub, home: Home) -> None:
        await started(hub)

        await hub.supervisor.set_enabled("tapo", False)

        assert (home.bulb.disconnects, home.strip.disconnects) == (1, 1)


class TestOperations:
    def test_the_light_s_operations_target_it(self) -> None:
        light_ops = {op for op, spec in PLUGIN.operations.items() if spec.target is Light}
        assert light_ops == {SET, TOGGLE}

    async def test_a_color_turns_the_light_on_in_color_mode(self, hub: Hub, home: Home) -> None:
        await started(hub)

        await set_light(hub, STRIP, color="#007aff")

        hue, saturation = hex_to_hs("#007aff")
        assert home.strip.changes() == [
            ("set_state", {"hue": hue, "saturation": saturation, "color_temp": 0})
        ]
        assert now(hub, STRIP) == doing(on=True, brightness=60, color=hs_to_hex(hue, saturation))

    async def test_a_color_temperature_outside_the_light_s_range_is_refused(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="color_temp=9000 is outside 2500 to 6500"):
            await set_light(hub, BULB, color_temp=9000)
        assert home.bulb.changes() == []

    async def test_the_strip_reaches_its_top_white(self, hub: Hub, home: Home) -> None:
        await started(hub)

        await set_light(hub, STRIP, color_temp=9000, brightness=30)

        assert home.strip.changes() == [("set_state", {"brightness": 30, "color_temp": 9000})]
        assert now(hub, STRIP) == doing(on=True, brightness=30, color_temp=9000)

    async def test_a_color_stops_the_running_effect_first(self, hub: Hub, home: Home) -> None:
        home.strip.on, home.strip.effect = True, "Aurora"
        await started(hub)

        await set_light(hub, STRIP, color="#ff0000")

        assert [name for name, _ in home.strip.changes()] == ["set_effect", "set_state"]
        assert home.strip.changes()[0] == ("set_effect", {"effect": "Off", "brightness": None})
        assert light(hub, STRIP).effect is None

    async def test_an_effect_on_a_light_that_is_off_turns_it_on(self, hub: Hub, home: Home) -> None:
        await started(hub)

        await set_light(hub, STRIP, effect="Sunset", brightness=70)

        assert home.strip.changes() == [
            ("set_effect", {"effect": "Sunset", "brightness": 70}),
            ("set_state", {"light_on": True}),
        ]
        assert light(hub, STRIP).effect == "Sunset"

    async def test_an_effect_the_light_does_not_have_is_refused(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="not offered"):
            await set_light(hub, BULB, effect="Aurora")

    async def test_a_capability_the_light_lacks_is_refused(self, hub: Hub, home: Home) -> None:
        home.bulb.colors = False
        await started(hub)

        with pytest.raises(InvalidArguments, match="Bulb does not support color"):
            await set_light(hub, BULB, color="#ff0000")
        assert home.bulb.changes() == []

    async def test_brightness_zero_turns_the_light_off(self, hub: Hub, home: Home) -> None:
        home.bulb.on = True
        await started(hub)

        await set_light(hub, BULB, brightness=0)

        assert home.bulb.changes() == [("turn_off", {})]
        assert not light(hub, BULB).on

    async def test_a_guest_toggles_and_changes_a_light(self, hub: Hub) -> None:
        await started(hub)

        await call(hub, BULB, TOGGLE, GUEST)
        assert light(hub, BULB).on
        await set_light(hub, BULB, GUEST, brightness=20)
        assert light(hub, BULB).brightness == 20
        await call(hub, BULB, TOGGLE, GUEST)
        assert not light(hub, BULB).on

    async def test_a_light_hidden_from_guests_refuses_them(self, hub: Hub) -> None:
        await started(hub)
        await hub.supervisor.set_guests(BULB, False)

        with pytest.raises(PermissionDenied):
            await call(hub, BULB, TOGGLE, GUEST)

    async def test_an_unreachable_light_fails_the_call(self, hub: Hub, home: Home) -> None:
        await started(hub)
        home.bulb.reachable = False

        with pytest.raises(OperationFailed, match="unreachable"):
            await call(hub, BULB, TOGGLE)


def captured(home: Home, local_id: str) -> Call:
    found = home.connection().entities[local_id].capture()
    assert found is not None
    return found


class TestCapture:
    async def test_a_light_with_an_effect_comes_back_to_it(self, hub: Hub, home: Home) -> None:
        home.strip.on, home.strip.brightness, home.strip.effect = True, 40, "Aurora"
        # A colour under the effect: the effect is what comes back.
        home.strip.hue, home.strip.saturation, home.strip.color_temp = 120, 100, 0
        await started(hub)
        assert light(hub, STRIP).color == "#00ff00"

        assert captured(home, "l900_000002") == Call(
            target=STRIP, op=SET, args={"on": True, "brightness": 40, "effect": "Aurora"}
        )

    async def test_a_light_that_is_off_comes_back_off(self, hub: Hub, home: Home) -> None:
        home.bulb.on = True
        await started(hub)
        white = captured(home, "l530_000001")
        assert white == Call(
            target=BULB, op=SET, args={"on": True, "brightness": 60, "color_temp": 2700}
        )
        await call(hub, BULB, TOGGLE)

        assert captured(home, "l530_000001") == Call(target=BULB, op=SET, args={"on": False})
        await hub.supervisor.operations.call(white.target, white.op, white.args, OWNER)
        assert now(hub, BULB) == doing(on=True, brightness=60, color_temp=2700)


class TestPolling:
    async def test_a_poll_follows_changes(self, hub: Hub, home: Home) -> None:
        await started(hub)
        home.bulb.on, home.bulb.brightness = True, 10
        home.bulb.hue, home.bulb.saturation, home.bulb.color_temp = 120, 100, 0

        await home.connection().poll()

        assert now(hub, BULB) == doing(on=True, brightness=10, color="#00ff00")

    async def test_a_silent_light_is_offline_and_the_other_stays_live(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)
        tapo = home.connection()
        home.strip.reachable, home.bulb.on = False, True

        with pytest.raises(OperationFailed, match=r"l900_000002: .*192\.0\.2\.11 is unreachable"):
            await tapo.poll()

        assert status(hub, STRIP) == "offline"
        assert light(hub, BULB).on
        home.strip.reachable = True
        await tapo.poll()
        assert status(hub, STRIP) == "live"

    async def test_a_light_that_fails_its_polls_degrades_the_connection(
        self, hub: Hub, home: Home
    ) -> None:
        home.job_seconds = 0.05
        await started(hub)
        home.strip.reachable = False

        await until_health(hub, "degraded")

        assert (await settled(hub)).status == "running"
        assert status(hub, STRIP) == "offline"
        assert status(hub, BULB) == "live"
        home.strip.reachable = True
        await until_health(hub, "ok")
        assert status(hub, STRIP) == "live"

    async def test_an_offline_light_fails_the_call(self, hub: Hub, home: Home) -> None:
        await started(hub)

        def strip_gone() -> None:
            home.strip.reachable = False

        await restarted(hub, strip_gone)

        with pytest.raises(OperationFailed, match="Strip is offline"):
            await call(hub, STRIP, TOGGLE)


class TestRediscovery:
    async def test_a_known_light_missing_at_start_is_kept_until_found_at_a_new_address(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        def strip_gone() -> None:
            home.strip.reachable, home.strip.host = False, "192.0.2.99"

        await restarted(hub, strip_gone)
        tapo = home.connection()

        assert status(hub, STRIP) == "offline"
        assert name(hub, STRIP) == "Strip"
        with pytest.raises(OperationFailed, match="not reachable: l900_000002"):
            await tapo.rediscover()

        home.strip.reachable = True
        logins = home.logins()
        await tapo.rediscover()

        assert now(hub, STRIP) == doing(on=False, brightness=60, color_temp=2700)
        assert light(hub, STRIP).color_temp_range == Range(min=2500, max=9000)
        # Only the strip logs in again; the bulb answers its polls.
        assert home.logins() == [logins[0], logins[1] + 1]
        await set_light(hub, STRIP, on=True)
        assert light(hub, STRIP).on

    async def test_a_start_that_finds_none_of_its_known_lights_keeps_them_offline(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        def all_gone() -> None:
            for lamp in home.lamps:
                lamp.reachable = False

        await restarted(hub, all_gone)

        assert (status(hub, BULB), status(hub, STRIP)) == ("offline", "offline")
        for lamp in home.lamps:
            lamp.reachable = True
        await home.connection().rediscover()
        assert light(hub, BULB).on is False
        assert light(hub, STRIP).on is False

    async def test_a_light_at_a_new_address_is_found_again(self, hub: Hub, home: Home) -> None:
        await started(hub)
        tapo = home.connection()
        home.strip.host = "192.0.2.99"  # a new DHCP lease
        with pytest.raises(OperationFailed):
            await tapo.poll()
        before = home.strip.disconnects

        await tapo.rediscover()

        assert light(hub, STRIP).on is False
        # The device at the old address is let go.
        assert home.strip.disconnects == before + 1
        await tapo.poll()

    async def test_a_new_light_is_adopted_and_kept(self, hub: Hub, home: Home) -> None:
        await started(hub)
        desk = Lamp("L530", "00:00:00:00:00:03", "192.0.2.12", "Desk")
        home.lamps.append(desk)

        await home.connection().rediscover()

        assert name(hub, "tapo.l530_000003") == "Desk"
        assert light(hub, "tapo.l530_000003").on is False

        def desk_gone() -> None:
            desk.reachable = False

        await restarted(hub, desk_gone)
        assert status(hub, "tapo.l530_000003") == "offline"

    async def test_a_missing_light_renamed_meanwhile_comes_back_with_its_new_name(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        def strip_gone() -> None:
            home.strip.reachable = False

        await restarted(hub, strip_gone)
        home.strip.reachable, home.strip.alias = True, "Shelf"

        await home.connection().rediscover()

        assert name(hub, STRIP) == "Shelf"
        assert light(hub, STRIP).on is False
        await call(hub, STRIP, TOGGLE)
        assert light(hub, STRIP).on

    async def test_a_call_waiting_while_the_light_moves_uses_its_new_address(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)
        tapo = home.connection()
        home.strip.host = "192.0.2.99"  # a new DHCP lease
        with pytest.raises(OperationFailed):
            await tapo.poll()
        home.strip.gate = asyncio.Event()
        # The first call holds the light, on the device at the old address.
        first = asyncio.create_task(call(hub, STRIP, TOGGLE))
        await asyncio.sleep(0.01)
        logins = home.logins()[1]
        rediscovery = asyncio.create_task(tapo.rediscover())
        await until(lambda: home.logins()[1] > logins)
        for _ in range(10):  # the rediscovery waits for the light
            await asyncio.sleep(0)
        second = asyncio.create_task(call(hub, STRIP, TOGGLE))
        await asyncio.sleep(0.01)

        home.strip.gate.set()

        with pytest.raises(OperationFailed, match="unreachable"):
            await first
        await rediscovery
        await second
        assert light(hub, STRIP).on

    async def test_rediscovery_leaves_the_lights_that_answer_alone(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)
        before = [list(lamp.requests) for lamp in home.lamps]

        await home.connection().rediscover()

        assert [lamp.requests for lamp in home.lamps] == before


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
