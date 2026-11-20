"""The tapo plugin in a real hub, against a double of python-kasa: `Discover` and the
devices it finds. The plugin's own kasa code runs for real."""

import asyncio
import dataclasses
from collections.abc import AsyncIterator, Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

import pytest
from kasa import AuthenticationError, Credentials, Discover, Module
from kasa.interfaces.light import HSV, ColorTempRange, LightState
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter.wire import PluginOut
from shelter_core import (
    Entity,
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
    Plugin,
    Ref,
    Scope,
    Step,
)
from shelter_tapo import PLUGIN, Tapo
from shelter_tapo.light import Light, hex_to_hs, hs_to_hex
from shelter_tapo.settings import TapoSettings

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
ACCOUNT: dict[str, JsonValue] = {"username": "me@example.com", "password": "pw"}
ALL_CAPS = frozenset({"brightness", "color", "color_temp", "effects"})
BULB_MAC, STRIP_MAC = "00:00:00:00:00:01", "00:00:00:00:00:02"
BULB, STRIP = "bulb.light", "strip.light"
EFFECT_OFF = "Off"

type Request = tuple[str, dict[str, object]]


@dataclass
class Lamp:
    """A device on the LAN and its state, which outlives each kasa `Device` made for it.
    `account`: the Tapo account it logs in with; None is any. `answers`: False when it
    answers a broadcast but no request. `hangs`: its login never ends."""

    model: str
    mac: str
    host: str
    alias: str
    effects: tuple[str, ...] = ()
    temp_range: tuple[int, int] | None = (2500, 6500)
    brightness_range: tuple[int, int] = (0, 100)
    # The colour presets, as python-kasa reads them: (hue, saturation, color_temp).
    presets: tuple[tuple[int | None, int | None, int | None], ...] = ()
    colors: bool = True
    light: bool = True
    on: bool = False
    brightness: int = 60
    hue: int = 0
    saturation: int = 0
    color_temp: int = 2700  # 0 in color mode
    effect: str | None = None
    reachable: bool = True
    answers: bool = True
    hangs: bool = False
    account: str | None = None
    requests: list[Request] = field(default_factory=list[Request])
    disconnects: int = 0

    def changes(self) -> list[Request]:
        return [r for r in self.requests if r[0] != "update"]


class FakeLightModule:
    """kasa's `Light` interface."""

    def __init__(self, device: "FakeDevice") -> None:
        self._device = device
        self._lamp = device.lamp

    def has_feature(self, name: str) -> bool:
        return name == "brightness" or (name == "hsv" and self._lamp.colors)

    def get_feature(self, name: str) -> "FakeFeature | None":
        if name != "brightness":
            return None
        return FakeFeature(*self._lamp.brightness_range)

    @property
    def brightness(self) -> int:
        return self._lamp.brightness

    @property
    def hsv(self) -> HSV:
        return HSV(self._lamp.hue, self._lamp.saturation, self._lamp.brightness)

    @property
    def color_temp(self) -> int:
        return self._lamp.color_temp

    async def set_state(self, state: LightState) -> None:
        given = {k: v for k, v in dataclasses.asdict(state).items() if v is not None}
        self._device.request("set_state", **given)
        lamp = self._lamp
        lamp.on = state.light_on is not False
        lamp.brightness = lamp.brightness if state.brightness is None else state.brightness
        lamp.hue = lamp.hue if state.hue is None else state.hue
        lamp.saturation = lamp.saturation if state.saturation is None else state.saturation
        lamp.color_temp = lamp.color_temp if state.color_temp is None else state.color_temp


class FakeLightEffect:
    def __init__(self, device: "FakeDevice") -> None:
        self._device = device
        self._lamp = device.lamp

    @property
    def effect_list(self) -> list[str]:
        return [EFFECT_OFF, *self._lamp.effects]

    @property
    def effect(self) -> str:
        return self._lamp.effect or EFFECT_OFF

    async def set_effect(self, effect: str, *, brightness: int | None = None) -> None:
        self._device.request("set_effect", effect=effect, brightness=brightness)
        self._lamp.effect = None if effect == EFFECT_OFF else effect
        if brightness is not None:
            self._lamp.brightness = brightness


@dataclass(frozen=True, slots=True)
class FakeFeature:
    minimum_value: int
    maximum_value: int


@dataclass(frozen=True, slots=True)
class FakeLightPreset:
    preset_states_list: tuple[LightState, ...]


@dataclass(frozen=True, slots=True)
class FakeColorTemperature:
    valid_temperature_range: ColorTempRange


class FakeDevice:
    """kasa's `Device`, as discovery returns it: one per discovery of a lamp. It talks to
    the address the lamp had then."""

    def __init__(self, lamp: Lamp, credentials: Credentials | None) -> None:
        self.lamp = lamp
        self.host = lamp.host
        self._credentials = credentials
        self.modules: dict[object, object] = {}
        if lamp.light:
            self.modules[Module.Light] = FakeLightModule(self)
        if lamp.effects:
            self.modules[Module.LightEffect] = FakeLightEffect(self)
        if lamp.temp_range:
            self.modules[Module.ColorTemperature] = FakeColorTemperature(
                ColorTempRange(*lamp.temp_range)
            )
        if lamp.presets:
            self.modules[Module.LightPreset] = FakeLightPreset(
                tuple(
                    LightState(brightness=50, hue=h, saturation=s, color_temp=t)
                    for h, s, t in lamp.presets
                )
            )

    def request(self, name: str, **args: object) -> None:
        lamp = self.lamp
        if not (lamp.reachable and lamp.answers) or lamp.host != self.host:
            raise ConnectionError(f"{self.host} is unreachable")
        lamp.requests.append((name, args))

    @property
    def model(self) -> str:
        return self.lamp.model

    @property
    def mac(self) -> str:
        return self.lamp.mac

    @property
    def alias(self) -> str:
        return self.lamp.alias

    @property
    def is_on(self) -> bool:
        return self.lamp.on

    async def update(self) -> None:
        username = self._credentials.username if self._credentials else None
        self.request("update")
        if self.lamp.hangs:
            await asyncio.Event().wait()
        if self.lamp.account not in (None, username):
            raise AuthenticationError("login refused")

    async def turn_off(self) -> None:
        self.request("turn_off")
        self.lamp.on = False

    async def disconnect(self) -> None:
        self.lamp.disconnects += 1


class Home:
    """The LAN: an L530 bulb and an L900 strip. `missed`: hosts broadcast discovery misses.
    `connections`: every Tapo connection made, to run its jobs."""

    def __init__(self) -> None:
        self.bulb = Lamp("L530", BULB_MAC, "192.0.2.10", "Bulb", ("Party", "Relax"))
        self.strip = Lamp(
            "L900", STRIP_MAC, "192.0.2.11", "Strip", ("Aurora", "Sunset"), temp_range=(2500, 9000)
        )
        self.lamps = [self.bulb, self.strip]
        self.missed: set[str] = set()
        self.connections: list[Tapo] = []

    async def discover(
        self, *, credentials: Credentials | None = None, **_: object
    ) -> dict[str, FakeDevice]:
        return {
            lamp.host: FakeDevice(lamp, credentials)
            for lamp in self.lamps
            if lamp.reachable and lamp.host not in self.missed
        }

    async def discover_single(
        self, host: str, *, credentials: Credentials | None = None, **_: object
    ) -> FakeDevice:
        for lamp in self.lamps:
            if lamp.host == host and lamp.reachable:
                return FakeDevice(lamp, credentials)
        raise TimeoutError(f"no answer from {host}")

    def connection(self, connection: str) -> Tapo:
        return next(c for c in reversed(self.connections) if c.id == connection)


def recording(home: Home) -> Plugin:
    """The plugin, with each connection made kept in `home`."""

    class Recorded(Tapo):
        def __init__(self, scope: Scope, settings: TapoSettings) -> None:
            super().__init__(scope, settings)
            home.connections.append(self)

    return dataclasses.replace(PLUGIN, connection=Recorded)


@pytest.fixture
def home(monkeypatch: pytest.MonkeyPatch) -> Home:
    home = Home()
    monkeypatch.setattr(Discover, "discover", home.discover)
    monkeypatch.setattr(Discover, "discover_single", home.discover_single)
    return home


@pytest.fixture
async def hub(tmp_path: Path, home: Home) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[recording(home)])
    async with hub.running():
        yield hub


def device(mac: str, **more: JsonValue) -> dict[str, JsonValue]:
    return {**ACCOUNT, "mac": mac, **more}


async def until(done: Callable[[], object]) -> None:
    async with asyncio.timeout(WAIT):
        while not done():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def settled(hub: Hub, connection: str) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def added(hub: Hub, connection: str, settings: Mapping[str, JsonValue]) -> ConnectionInfo:
    await hub.connections.add("tapo", settings, connection=connection)
    return await settled(hub, connection)


async def started(hub: Hub, connection: str = "bulb", mac: str = BULB_MAC) -> None:
    assert (await added(hub, connection, device(mac))).status == "running"


async def failed(hub: Hub, settings: Mapping[str, JsonValue]) -> str:
    """The problem of a connection with these settings, which fails its start."""
    info = await added(hub, "bulb", settings)
    assert info.status == "error"
    assert info.problem is not None
    return info.problem


def status(hub: Hub, entity_id: str) -> str:
    state = hub.state.get(entity_id)
    assert state is not None
    return state.status


def light(hub: Hub, entity_id: str) -> Light:
    state = hub.state.get(entity_id)
    assert state is not None
    assert state.status == "live"
    assert isinstance(state.value, Light)
    return state.value


def entity(hub: Hub, entity_id: str) -> Entity:
    found = hub.operations.validate("tapo.toggle", {"light": entity_id}).entity
    assert found is not None
    return found


async def set_light(hub: Hub, caller: Caller = OWNER, **args: JsonValue) -> None:
    await hub.operations.run("tapo.set_light", args, caller)


class TestStart:
    async def test_a_connection_finds_its_device_by_mac(self, hub: Hub, home: Home) -> None:
        await started(hub, "strip", STRIP_MAC.lower().replace(":", "-"))

        strip = entity(hub, STRIP)
        assert (strip.type_id, strip.name, strip.guests) == ("tapo.light", "Strip", True)
        assert strip.capabilities == ALL_CAPS
        assert strip.options == {"effects": ("Aurora", "Sunset")}
        assert strip.ranges == {"brightness": (0, 100), "color_temp": (2500, 9000)}
        assert light(hub, STRIP) == Light(on=False, brightness=60, color_temp=2700)
        # The other device answered the broadcast; it is let go without a login.
        assert (home.bulb.requests, home.bulb.disconnects) == ([], 1)

    async def test_two_devices_are_two_connections(self, hub: Hub, home: Home) -> None:
        home.strip.account = "other@example.com"
        await started(hub)
        strip = device(STRIP_MAC, username="other@example.com")
        assert (await added(hub, "strip", strip)).status == "running"

        assert entity(hub, BULB).name == "Bulb"
        assert entity(hub, STRIP).name == "Strip"

    async def test_a_bulb_without_color_has_no_color_capability(self, hub: Hub, home: Home) -> None:
        home.bulb.colors, home.bulb.effects, home.bulb.temp_range = False, (), None
        await started(hub)

        bulb = entity(hub, BULB)
        assert (bulb.capabilities, bulb.options) == (frozenset({"brightness"}), {})
        assert bulb.ranges == {"brightness": (0, 100)}
        assert light(hub, BULB) == Light(on=False, brightness=60)

    async def test_the_colour_presets_are_the_light_s_colours(self, hub: Hub, home: Home) -> None:
        # Red, a repeat of it, a white preset and a brightness-only preset.
        home.bulb.presets = ((0, 100, 0), (0, 100, None), (30, 0, 2700), (None, None, None))
        home.bulb.effects = ()
        await started(hub)

        assert entity(hub, BULB).options == {"colors": ("#ff0000",)}

    async def test_a_device_broadcast_misses_is_found_at_its_host(
        self, hub: Hub, home: Home
    ) -> None:
        home.missed = {home.bulb.host}
        problem = await failed(hub, device(BULB_MAC))
        assert f"no Tapo device with MAC {BULB_MAC} answered the broadcast" in problem

        await hub.connections.change("bulb", device(BULB_MAC, host=home.bulb.host))

        assert (await settled(hub, "bulb")).status == "running"
        assert light(hub, BULB).on is False

    async def test_a_host_with_another_device_does_not_count(self, hub: Hub, home: Home) -> None:
        home.missed = {home.bulb.host}

        problem = await failed(hub, device(BULB_MAC, host=home.strip.host))

        assert "or at 192.0.2.11" in problem
        assert home.strip.disconnects == 2  # after the broadcast, then after the probe

    async def test_a_device_that_refuses_the_login_fails_the_start(
        self, hub: Hub, home: Home
    ) -> None:
        home.bulb.account = "someone@example.com"

        problem = await failed(hub, device(BULB_MAC))

        assert "L530 at 192.0.2.10 refused this login" in problem
        assert "Third-Party Compatibility" in problem
        assert home.bulb.disconnects == 1

    async def test_a_device_that_does_not_answer_fails_the_start(
        self, hub: Hub, home: Home
    ) -> None:
        home.bulb.answers = False

        problem = await failed(hub, device(BULB_MAC))

        assert "L530 at 192.0.2.10 did not answer: 192.0.2.10 is unreachable" in problem

    async def test_a_device_that_is_not_a_light_fails_the_start(self, hub: Hub, home: Home) -> None:
        plug = Lamp("P110", "00:00:00:00:00:03", "192.0.2.12", "Plug", light=False)
        home.lamps.append(plug)

        problem = await failed(hub, device(plug.mac))

        assert problem.endswith("P110 at 192.0.2.12 is not a light")
        assert plug.disconnects == 1

    async def test_a_start_stopped_during_the_login_disconnects_the_device(
        self, hub: Hub, home: Home
    ) -> None:
        home.bulb.hangs = True
        await hub.connections.add("tapo", device(BULB_MAC), connection="bulb")
        await until(lambda: home.bulb.requests)

        await hub.connections.set_enabled("bulb", False)

        await until(lambda: home.bulb.disconnects == 1)

    async def test_a_mac_that_is_not_one_is_refused(self, hub: Hub) -> None:
        with pytest.raises(InvalidArguments):
            await hub.connections.add("tapo", device("00:00:00:00:01"))

    async def test_stop_disconnects_the_device(self, hub: Hub, home: Home) -> None:
        await started(hub)
        before = home.bulb.disconnects

        await hub.connections.set_enabled("bulb", False)

        assert home.bulb.disconnects == before + 1


async def test_the_settings_form_suggests_the_devices_that_answer(hub: Hub) -> None:
    plugins = await hub.operations.run("connections.plugins", {}, OWNER)

    assert isinstance(plugins, list)
    (tapo,) = (p for p in cast(list[PluginOut], plugins) if p.id == "tapo")
    properties = cast(dict[str, dict[str, JsonValue]], tapo.settings["properties"])
    mac = properties["mac"]
    assert mac["suggestions"] == [
        {"value": BULB_MAC, "label": f"L530 at 192.0.2.10 ({BULB_MAC})"},
        {"value": STRIP_MAC, "label": f"L900 at 192.0.2.11 ({STRIP_MAC})"},
    ]


class TestOperations:
    async def test_a_color_turns_the_light_on_in_color_mode(self, hub: Hub, home: Home) -> None:
        await started(hub, "strip", STRIP_MAC)

        await set_light(hub, light=STRIP, color="#007aff")

        hue, saturation = hex_to_hs("#007aff")
        assert home.strip.changes() == [
            ("set_state", {"hue": hue, "saturation": saturation, "color_temp": 0})
        ]
        assert light(hub, STRIP) == Light(on=True, brightness=60, color=hs_to_hex(hue, saturation))

    async def test_a_color_temperature_outside_the_light_s_range_is_refused(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="color_temp=9000 is outside 2500 to 6500"):
            await set_light(hub, light=BULB, color_temp=9000)
        assert home.bulb.changes() == []

    async def test_the_strip_reaches_its_top_white(self, hub: Hub, home: Home) -> None:
        await started(hub, "strip", STRIP_MAC)

        await set_light(hub, light=STRIP, color_temp=9000, brightness=30)

        assert home.strip.changes() == [("set_state", {"brightness": 30, "color_temp": 9000})]
        assert light(hub, STRIP) == Light(on=True, brightness=30, color_temp=9000)

    async def test_a_color_stops_the_running_effect_first(self, hub: Hub, home: Home) -> None:
        home.strip.on, home.strip.effect = True, "Aurora"
        await started(hub, "strip", STRIP_MAC)

        await set_light(hub, light=STRIP, color="#ff0000")

        assert [name for name, _ in home.strip.changes()] == ["set_effect", "set_state"]
        assert home.strip.changes()[0] == ("set_effect", {"effect": "Off", "brightness": None})
        assert light(hub, STRIP).effect is None

    async def test_an_effect_on_a_light_that_is_off_turns_it_on(self, hub: Hub, home: Home) -> None:
        await started(hub, "strip", STRIP_MAC)

        await set_light(hub, light=STRIP, effect="Sunset", brightness=70)

        assert home.strip.changes() == [
            ("set_effect", {"effect": "Sunset", "brightness": 70}),
            ("set_state", {"light_on": True}),
        ]
        assert light(hub, STRIP).effect == "Sunset"

    async def test_an_effect_the_light_does_not_have_is_refused(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="not offered"):
            await set_light(hub, light=BULB, effect="Aurora")

    async def test_a_capability_the_light_lacks_is_refused(self, hub: Hub, home: Home) -> None:
        home.bulb.colors = False
        await started(hub)

        with pytest.raises(InvalidArguments, match="Bulb does not support color"):
            await set_light(hub, light=BULB, color="#ff0000")
        assert home.bulb.changes() == []

    async def test_brightness_zero_turns_the_light_off(self, hub: Hub, home: Home) -> None:
        home.bulb.on = True
        await started(hub)

        await set_light(hub, light=BULB, brightness=0)

        assert home.bulb.changes() == [("turn_off", {})]
        assert not light(hub, BULB).on

    async def test_a_guest_toggles_and_changes_a_light(self, hub: Hub) -> None:
        await started(hub)

        await hub.operations.run("tapo.toggle", {"light": BULB}, GUEST)
        assert light(hub, BULB).on
        await set_light(hub, GUEST, light=BULB, brightness=20)
        assert light(hub, BULB).brightness == 20
        await hub.operations.run("tapo.toggle", {"light": BULB}, GUEST)
        assert not light(hub, BULB).on

    async def test_a_light_hidden_from_guests_refuses_them(self, hub: Hub) -> None:
        await started(hub)
        await hub.connections.set_guests(BULB, False)

        with pytest.raises(PermissionDenied):
            await hub.operations.run("tapo.toggle", {"light": BULB}, GUEST)

    async def test_an_unreachable_light_fails_the_call(self, hub: Hub, home: Home) -> None:
        await started(hub)
        home.bulb.reachable = False

        with pytest.raises(OperationFailed, match="unreachable"):
            await hub.operations.run("tapo.toggle", {"light": BULB}, OWNER)


class TestPolling:
    async def test_a_poll_follows_changes(self, hub: Hub, home: Home) -> None:
        await started(hub)
        home.bulb.on, home.bulb.brightness = True, 10
        home.bulb.hue, home.bulb.saturation, home.bulb.color_temp = 120, 100, 0

        await home.connection("bulb").poll()

        assert light(hub, BULB) == Light(on=True, brightness=10, color="#00ff00")

    async def test_a_device_at_a_new_address_is_found_again(self, hub: Hub, home: Home) -> None:
        await started(hub)
        home.bulb.host, home.bulb.on = "192.0.2.99", True  # a new DHCP lease
        before = home.bulb.disconnects

        await home.connection("bulb").poll()

        assert light(hub, BULB).on
        # The device at the old address is let go.
        assert home.bulb.disconnects == before + 1

    async def test_a_silent_device_is_offline_until_it_answers_again(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)
        tapo = home.connection("bulb")
        home.bulb.reachable = False

        with pytest.raises(ConnectionError, match=r"192\.0\.2\.10 is unreachable"):
            await tapo.poll()
        assert status(hub, BULB) == "offline"

        home.bulb.reachable = True
        await tapo.poll()

        assert status(hub, BULB) == "live"


def test_capture_gives_the_step_that_brings_the_light_back() -> None:
    strip = Entity.create("tapo", "tapo", "strip", Light, "Strip", ALL_CAPS)
    on = Light(on=True, brightness=40, color="#ff0000", effect="Aurora")

    assert on.capture(Ref(strip)) == Step(
        op="tapo.set_light",
        args={"light": "tapo.strip", "on": True, "brightness": 40, "effect": "Aurora"},
    )
    assert Light(on=False, brightness=40).capture(Ref(strip)) == Step(
        op="tapo.set_light", args={"light": "tapo.strip", "on": False}
    )
    assert on.describe() == "on, brightness 40, effect Aurora"
    assert Light(on=True, color_temp=2700).describe() == "on, white 2700K"


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
