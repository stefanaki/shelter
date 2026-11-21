"""The tapo plugin in a real hub, against a double of python-kasa: `Discover` and the
devices it finds. The plugin's own kasa code runs for real."""

import asyncio
import dataclasses
import logging
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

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
from shelter.wire import ConnectionAdminOut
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
OTHER: dict[str, JsonValue] = {"username": "other@example.com", "password": "pw"}
ALL_CAPS = frozenset({"brightness", "color", "color_temp", "effects"})
BULB, STRIP = "tapo.l530_000001", "tapo.l900_000002"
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
    `connections`: every Tapo connection made, to run its jobs. `job_seconds`: when set, the
    interval of every connection's jobs."""

    def __init__(self) -> None:
        self.bulb = Lamp("L530", "00:00:00:00:00:01", "192.0.2.10", "Bulb", ("Party", "Relax"))
        self.strip = Lamp(
            "L900",
            "00:00:00:00:00:02",
            "192.0.2.11",
            "Strip",
            ("Aurora", "Sunset"),
            temp_range=(2500, 9000),
        )
        self.lamps = [self.bulb, self.strip]
        self.missed: set[str] = set()
        self.connections: list[Tapo] = []
        self.job_seconds: float | None = None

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

    def connection(self, connection: str = "tapo") -> Tapo:
        return next(c for c in reversed(self.connections) if c.id == connection)

    def logins(self) -> list[int]:
        return [sum(1 for name, _ in lamp.requests if name == "update") for lamp in self.lamps]


def recording(home: Home) -> Plugin:
    """The plugin, with each connection made kept in `home`."""

    class Recorded(Tapo):
        def __init__(self, scope: Scope, settings: TapoSettings) -> None:
            super().__init__(scope, settings)
            home.connections.append(self)

        def every(
            self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
        ) -> None:
            super().every(home.job_seconds or seconds, job, now=now)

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


async def until(done: Callable[[], object]) -> None:
    async with asyncio.timeout(WAIT):
        while not done():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def settled(hub: Hub, connection: str = "tapo") -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get(connection)).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def started(hub: Hub, settings: Mapping[str, JsonValue] = ACCOUNT) -> str:
    connection = await hub.connections.add("tapo", settings)
    assert (await settled(hub, connection)).status == "running"
    return connection


async def failed(hub: Hub, settings: Mapping[str, JsonValue] = ACCOUNT) -> str:
    """The problem of a connection with these settings, which fails its start."""
    info = await settled(hub, await hub.connections.add("tapo", settings))
    assert info.status == "error"
    assert info.problem is not None
    return info.problem


async def restarted(hub: Hub, change: Callable[[], None]) -> None:
    """Stop the connection, `change` the LAN, start it again."""
    await hub.connections.set_enabled("tapo", False)
    change()
    await hub.connections.set_enabled("tapo", True)
    assert (await settled(hub)).status == "running"


async def health(hub: Hub) -> str:
    found = await hub.operations.run("connections.get", {"id": "tapo"}, OWNER)
    assert isinstance(found, ConnectionAdminOut)
    return found.health.level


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
    async def test_each_light_found_is_an_entity(self, hub: Hub) -> None:
        await started(hub)

        strip = entity(hub, STRIP)
        assert (strip.type_id, strip.name, strip.guests) == ("tapo.light", "Strip", True)
        assert strip.capabilities == ALL_CAPS
        assert strip.options == {"effects": ("Aurora", "Sunset")}
        assert strip.ranges == {"brightness": (0, 100), "color_temp": (2500, 9000)}
        assert light(hub, STRIP) == Light(on=False, brightness=60, color_temp=2700)
        assert entity(hub, BULB).name == "Bulb"
        assert light(hub, BULB) == Light(on=False, brightness=60, color_temp=2700)

    async def test_a_light_broadcast_misses_is_found_at_a_given_host(
        self, hub: Hub, home: Home
    ) -> None:
        home.missed = {home.strip.host}
        await started(hub)
        assert hub.state.get(STRIP) is None

        await hub.connections.change("tapo", {**ACCOUNT, "hosts": [home.strip.host]})

        assert (await settled(hub)).status == "running"
        assert light(hub, STRIP).on is False
        assert light(hub, BULB).on is False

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

    async def test_a_device_that_is_not_a_light_is_left_out(self, hub: Hub, home: Home) -> None:
        plug = Lamp("P110", "00:00:00:00:00:03", "192.0.2.12", "Plug", light=False)
        home.lamps.append(plug)
        await started(hub)

        assert hub.state.get("tapo.p110_000003") is None
        assert plug.disconnects == 1
        # Rediscovery does not log in to it again.
        await home.connection().rediscover()
        assert plug.requests == [("update", {})]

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
        assert (hub.state.get(STRIP), hub.state.get(f"{other}.l530_000001")) == (None, None)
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

    async def test_no_lights_fails_the_start_with_the_setup_help(
        self, hub: Hub, home: Home
    ) -> None:
        home.lamps = []

        problem = await failed(hub)

        assert "no Tapo lights found" in problem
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
        await hub.connections.add("tapo", ACCOUNT)
        await until(lambda: home.bulb.requests and home.strip.requests)

        await hub.connections.set_enabled("tapo", False)

        await until(lambda: (home.bulb.disconnects, home.strip.disconnects) == (1, 1))

    async def test_an_address_that_is_not_one_is_refused(self, hub: Hub) -> None:
        with pytest.raises(InvalidArguments):
            await hub.connections.add("tapo", {**ACCOUNT, "hosts": ["192.0.2"]})

    async def test_stop_disconnects_every_light(self, hub: Hub, home: Home) -> None:
        await started(hub)

        await hub.connections.set_enabled("tapo", False)

        assert (home.bulb.disconnects, home.strip.disconnects) == (1, 1)


class TestOperations:
    async def test_a_color_turns_the_light_on_in_color_mode(self, hub: Hub, home: Home) -> None:
        await started(hub)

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
        await started(hub)

        await set_light(hub, light=STRIP, color_temp=9000, brightness=30)

        assert home.strip.changes() == [("set_state", {"brightness": 30, "color_temp": 9000})]
        assert light(hub, STRIP) == Light(on=True, brightness=30, color_temp=9000)

    async def test_a_color_stops_the_running_effect_first(self, hub: Hub, home: Home) -> None:
        home.strip.on, home.strip.effect = True, "Aurora"
        await started(hub)

        await set_light(hub, light=STRIP, color="#ff0000")

        assert [name for name, _ in home.strip.changes()] == ["set_effect", "set_state"]
        assert home.strip.changes()[0] == ("set_effect", {"effect": "Off", "brightness": None})
        assert light(hub, STRIP).effect is None

    async def test_an_effect_on_a_light_that_is_off_turns_it_on(self, hub: Hub, home: Home) -> None:
        await started(hub)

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

        await home.connection().poll()

        assert light(hub, BULB) == Light(on=True, brightness=10, color="#00ff00")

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
            await hub.operations.run("tapo.toggle", {"light": STRIP}, OWNER)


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
        assert entity(hub, STRIP).name == "Strip"
        with pytest.raises(OperationFailed, match="not reachable: l900_000002"):
            await tapo.rediscover()

        home.strip.reachable = True
        logins = home.logins()
        await tapo.rediscover()

        assert light(hub, STRIP) == Light(on=False, brightness=60, color_temp=2700)
        strip = entity(hub, STRIP)
        assert (strip.capabilities, strip.ranges["color_temp"]) == (ALL_CAPS, (2500, 9000))
        # Only the strip logs in again; the bulb answers its polls.
        assert home.logins() == [logins[0], logins[1] + 1]
        await set_light(hub, light=STRIP, on=True)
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

        assert entity(hub, "tapo.l530_000003").name == "Desk"
        assert light(hub, "tapo.l530_000003").on is False

        def desk_gone() -> None:
            desk.reachable = False

        await restarted(hub, desk_gone)
        assert status(hub, "tapo.l530_000003") == "offline"

    async def test_rediscovery_leaves_the_lights_that_answer_alone(
        self, hub: Hub, home: Home
    ) -> None:
        await started(hub)
        before = [list(lamp.requests) for lamp in home.lamps]

        await home.connection().rediscover()

        assert [lamp.requests for lamp in home.lamps] == before


async def until_health(hub: Hub, level: str) -> None:
    async with asyncio.timeout(WAIT):
        # Health has no change event to wait on.
        while await health(hub) != level:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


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
