"""The lgtv plugin in a real hub, against a double of aiowebostv's `WebOsClient`, of the
Wake-on-LAN socket and of LG's developer site. The plugin's driver runs for real."""

import asyncio
import dataclasses
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path

import httpx
import pytest
from aiowebostv.buttons import BUTTONS as WEBOS_BUTTONS
from aiowebostv.exceptions import WebOsTvPairError, WebOsTvResponseTypeError
from aiowebostv.models import WebOsTvState
from assembled import hub_paths, make_hub
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.supervisor import ConnectionInfo
from shelter.uis import find_ui
from shelter_core import (
    Caller,
    InvalidArguments,
    OperationFailed,
    PermissionDenied,
)
from shelter_lgtv import PLUGIN
from shelter_lgtv import connection as connection_module
from shelter_lgtv import driver as driver_module
from shelter_lgtv import entities as entities_module
from shelter_lgtv.devmode import parse_hours
from shelter_lgtv.driver import magic_packet
from shelter_lgtv.entities import LgTvFeatures, LgTvState
from shelter_lgtv.remote import BUTTONS, STATE_COMMANDS
from shelter_media.tv import COMMANDS, TvApp, TvInput

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
TV = "lgtv.tv"
HOST, MAC = "192.0.2.20", "00:00:5e:00:53:01"
SETTINGS: dict[str, JsonValue] = {"host": HOST, "mac": MAC, "client_key": "known-key"}
LIVE_TV = "com.webos.app.livetv"
APPS = {
    LIVE_TV: "Live TV",
    "youtube.leanback.v4": "YouTube",
    "netflix": "Netflix",
    "org.shelter.tv": "Shelter",
}
INPUTS = {
    f"HDMI_{n}": {
        "id": f"HDMI_{n}",
        "label": f"HDMI {n}",
        "connected": n == 1,
        "appId": f"com.webos.app.hdmi{n}",
    }
    for n in (1, 2)
}
PAIRED_KEY = "new-key"


@dataclasses.dataclass
class FakeTv:
    """The TV on the LAN. Its state outlives each `WebOsClient` made for it."""

    powered: bool = True
    reachable: bool = True  # False: off the network, even Wake-on-LAN does not help
    accept_pairing: bool = True
    app: str = LIVE_TV
    volume: int = 12
    muted: bool = False
    channel: int = 1
    apps: dict[str, str] = dataclasses.field(default_factory=lambda: dict(APPS))
    buttons: list[str] = dataclasses.field(default_factory=list[str])
    toasts: list[str] = dataclasses.field(default_factory=list[str])
    wakes: list[tuple[str, str]] = dataclasses.field(default_factory=list[tuple[str, str]])
    keys: list[str | None] = dataclasses.field(default_factory=list[str | None])
    clients: list["FakeWebOsClient"] = dataclasses.field(default_factory=list["FakeWebOsClient"])

    def wake(self, mac: str, host: str) -> None:
        self.wakes.append((mac, host))
        if self.reachable:
            self.powered = True

    def state(self) -> WebOsTvState:
        return WebOsTvState(
            is_on=self.powered,
            current_app_id=self.app,
            volume=self.volume,
            muted=self.muted,
            sound_output="tv_speaker",
            apps={app_id: {"id": app_id, "title": title} for app_id, title in self.apps.items()},
            inputs=dict(INPUTS),
        )

    async def changed(self) -> None:
        for client in self.clients:
            await client.changed()


class FakeWebOsClient:
    """aiowebostv's `WebOsClient`: one per driver, connected while the TV is on."""

    def __init__(self, tv: FakeTv, host: str, client_key: str | None = None) -> None:
        assert host == HOST
        self._tv = tv
        self.client_key = client_key
        self.connect_task: asyncio.Task[object] | None = None
        self._closed = asyncio.Event()
        self._callbacks: list[Callable[[WebOsTvState], Awaitable[None]]] = []
        tv.keys.append(client_key)
        tv.clients.append(self)

    @property
    def tv_state(self) -> WebOsTvState:
        return self._tv.state()

    async def register_state_update_callback(
        self, callback: Callable[[WebOsTvState], Awaitable[None]]
    ) -> None:
        self._callbacks.append(callback)

    async def changed(self) -> None:
        if self.is_connected():
            for callback in self._callbacks:
                await callback(self.tv_state)

    def is_connected(self) -> bool:
        return self.connect_task is not None and not self.connect_task.done()

    async def connect(self) -> bool:
        if not (self._tv.powered and self._tv.reachable):
            raise ConnectionRefusedError("connection refused")
        if self.client_key is None:
            if not self._tv.accept_pairing:
                raise WebOsTvPairError("the user declined")
            self.client_key = PAIRED_KEY
        self._closed.clear()
        self.connect_task = asyncio.create_task(self._closed.wait())
        await asyncio.sleep(0)
        return True

    async def disconnect(self) -> None:
        await self._drop()

    async def _drop(self) -> None:
        self._closed.set()
        if self.connect_task is not None:
            await self.connect_task

    async def power_on(self) -> None:
        self._tv.powered = True
        await self._tv.changed()

    async def power_off(self) -> None:
        self._tv.powered = False
        await self._drop()  # as the real TV: the socket closes as it shuts down

    async def launch_app(self, app_id: str) -> None:
        if app_id not in self._tv.apps:
            raise WebOsTvResponseTypeError(
                {"type": "error", "id": 12, "error": "500 Application error", "payload": {}}
            )
        self._tv.app = app_id
        await self._tv.changed()

    async def send_message(self, message: str) -> None:
        self._tv.toasts.append(message)

    async def set_volume(self, volume: int) -> None:
        self._tv.volume = volume
        await self._tv.changed()

    async def volume_up(self) -> None:
        await self.set_volume(min(100, self._tv.volume + 1))

    async def volume_down(self) -> None:
        await self.set_volume(max(0, self._tv.volume - 1))

    async def set_mute(self, mute: bool) -> None:
        self._tv.muted = mute
        await self._tv.changed()

    async def button(self, name: str) -> None:
        self._tv.buttons.append(name)

    async def set_input(self, input_id: str) -> None:
        self._tv.app = str(INPUTS[input_id]["appId"])
        await self._tv.changed()

    async def channel_up(self) -> None:
        self._tv.channel += 1

    async def channel_down(self) -> None:
        self._tv.channel = max(1, self._tv.channel - 1)


class LgSite:
    """LG's developer site: answers with `hours` left, or fails with `status`."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.hours = "999:59:59"
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status != 200:
            return httpx.Response(self.status, text=f"boom {request.url}")
        message = self.hours if request.url.path.endswith("CheckDevModeSession.dev") else ""
        return httpx.Response(200, json={"result": "success", "errorMsg": message})


@pytest.fixture
def tv(monkeypatch: pytest.MonkeyPatch) -> FakeTv:
    tv = FakeTv()

    def client(host: str, client_key: str | None = None) -> FakeWebOsClient:
        return FakeWebOsClient(tv, host, client_key)

    monkeypatch.setattr(driver_module, "WebOsClient", client)
    monkeypatch.setattr(driver_module, "send_wol", tv.wake)
    monkeypatch.setattr(connection_module, "RECONNECT_SECONDS", 0.01)
    monkeypatch.setattr(entities_module, "WAKE_WAIT_SECONDS", 0.05)
    return tv


@pytest.fixture
def site() -> LgSite:
    return LgSite()


@pytest.fixture
async def hub(tmp_path: Path, tv: FakeTv, site: LgSite) -> AsyncIterator[Hub]:
    hub = make_hub(hub_paths(tmp_path), [PLUGIN], transport=httpx.MockTransport(site))
    async with hub.running():
        yield hub


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.supervisor.get("lgtv")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


async def started(hub: Hub, **settings: JsonValue) -> None:
    await hub.supervisor.add("lgtv", {**SETTINGS, **settings})
    info = await settled(hub)
    assert info.status == "running", info.problem


async def restarted(hub: Hub) -> None:
    await hub.supervisor.set_enabled("lgtv", False)
    await hub.supervisor.set_enabled("lgtv", True)
    assert (await settled(hub)).status == "running"


def value(hub: Hub) -> LgTvState:
    state = hub.registry.state(TV)
    assert state is not None
    assert state.status == "live"
    assert isinstance(state.value, LgTvState)
    return state.value


async def eventually(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def renew(hub: Hub) -> None:
    await hub.supervisor.operations.call("lgtv", "lgtv.renew_devmode", {}, OWNER)


async def run(hub: Hub, op: str, caller: Caller = OWNER, /, **args: JsonValue) -> None:
    await hub.supervisor.operations.call(TV, op, args, caller)


class TestStart:
    async def test_a_tv_that_is_on_has_live_state_apps_and_inputs(self, hub: Hub) -> None:
        await started(hub)

        v = value(hub)
        assert (v.on, v.app, v.app_name, v.volume, v.muted) == (True, LIVE_TV, "Live TV", 12, False)
        assert v.apps[0] == TvApp(id=LIVE_TV, name="Live TV")
        assert [a.name for a in v.apps] == ["Live TV", "Netflix", "Shelter", "YouTube"]
        assert v.inputs == (
            TvInput(id="HDMI_1", name="HDMI 1", connected=True),
            TvInput(id="HDMI_2", name="HDMI 2", connected=False),
        )
        assert (v.input, v.address, v.features) == (None, HOST, LgTvFeatures(wake=True))
        info = hub.registry.info(TV)
        assert info is not None
        assert (info.types, info.name, info.guests) == (("lgtv.tv", "media.tv"), "TV", False)

    async def test_a_tv_that_is_off_is_live_and_off(self, hub: Hub, tv: FakeTv) -> None:
        tv.powered = False
        await started(hub)

        assert value(hub) == LgTvState(on=False, address=HOST, features=LgTvFeatures(wake=True))

    async def test_app_names_and_levels_survive_the_tv_being_off(
        self, hub: Hub, tv: FakeTv
    ) -> None:
        await started(hub)
        await hub.supervisor.set_enabled("lgtv", False)
        tv.powered = False
        await hub.supervisor.set_enabled("lgtv", True)
        assert (await settled(hub)).status == "running"

        v = value(hub)
        assert not v.on
        assert (v.volume, v.muted) == (12, False)
        assert sorted(a.id for a in v.apps) == sorted(APPS)
        with pytest.raises(OperationFailed, match=r"^the TV is off$"):
            await run(hub, "media.tv.open", app="netflix")

    async def test_stop_closes_the_connection(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        await hub.supervisor.set_enabled("lgtv", False)

        assert not tv.clients[0].is_connected()

    async def test_turning_the_tv_on_with_its_remote_shows_up(self, hub: Hub, tv: FakeTv) -> None:
        tv.powered = False
        await started(hub)

        tv.powered = True

        await eventually(lambda: value(hub).on)


class TestPairing:
    async def test_a_new_pairing_key_is_saved_in_the_settings(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub, client_key=None)

        assert (await hub.supervisor.get("lgtv")).settings["client_key"] == PAIRED_KEY
        await restarted(hub)
        assert tv.keys == [None, PAIRED_KEY]

    async def test_a_refused_pairing_keeps_running_and_shows_in_health(
        self, hub: Hub, tv: FakeTv
    ) -> None:
        tv.accept_pairing = False
        await started(hub, client_key=None)

        assert not value(hub).on
        async with asyncio.timeout(WAIT):
            while (health := await hub.supervisor.health("lgtv")).problem is None:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        assert health.level != "ok"
        assert "accept the prompt on the TV" in health.problem


class TestPower:
    async def test_off_then_on_with_wake_on_lan(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        await run(hub, "media.tv.power", on=False)
        await eventually(lambda: not value(hub).on)
        assert (value(hub).volume, value(hub).muted) == (12, False)
        await run(hub, "media.tv.power", on=True)

        assert tv.wakes == [(MAC, HOST)]
        assert value(hub).on

    async def test_on_without_a_mac_fails_while_the_tv_is_off(self, hub: Hub, tv: FakeTv) -> None:
        tv.powered = False
        await started(hub, mac="")

        assert value(hub).features == LgTvFeatures(wake=False)
        with pytest.raises(OperationFailed, match="no MAC address"):
            await run(hub, "media.tv.power", on=True)

    async def test_on_keeps_waking_a_tv_that_does_not_answer(self, hub: Hub, tv: FakeTv) -> None:
        tv.powered = tv.reachable = False
        await started(hub)

        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.3):
                await run(hub, "media.tv.power", on=True)

        assert len(tv.wakes) > 1

    async def test_a_guest_may_not_use_the_tv(self, hub: Hub) -> None:
        await started(hub)

        with pytest.raises(PermissionDenied):
            await run(hub, "media.tv.power", GUEST, on=False)


class TestControls:
    async def test_open_an_app_and_show_a_toast(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        await run(hub, "media.tv.open", app="netflix")
        await run(hub, "media.tv.toast", message="Hello")

        assert value(hub).app_name == "Netflix"
        assert tv.toasts == ["Hello"]

    async def test_open_takes_exactly_one_offered_app_or_input(self, hub: Hub) -> None:
        await started(hub)

        for bad in ({}, {"app": "netflix", "input": "HDMI_1"}):
            with pytest.raises(InvalidArguments, match="exactly one of app or input"):
                await run(hub, "media.tv.open", **bad)
        with pytest.raises(InvalidArguments, match="not offered"):
            await run(hub, "media.tv.open", app="no.such.app")

    async def test_the_tv_refusing_an_app_is_a_plain_error(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)
        del tv.apps["netflix"]  # gone from the TV, still offered

        with pytest.raises(
            OperationFailed, match=r"^the TV didn't open netflix: 500 Application error$"
        ):
            await run(hub, "media.tv.open", app="netflix")

    async def test_inputs_switch_and_show_as_the_app(self, hub: Hub) -> None:
        await started(hub)

        await run(hub, "media.tv.open", input="HDMI_1")

        assert (value(hub).input, value(hub).app_name) == ("HDMI_1", "HDMI 1")

    async def test_a_new_app_is_offered_at_once(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        tv.apps["new.app"] = "New App"
        await tv.changed()

        assert "new.app" in [a.id for a in value(hub).apps]
        await run(hub, "media.tv.open", app="new.app")
        assert value(hub).app_name == "New App"

    async def test_volume_level_and_steps(self, hub: Hub) -> None:
        await started(hub)

        await run(hub, "media.tv.remote", volume=30)
        for command in ("volume_up", "volume_up", "volume_down"):
            await run(hub, "media.tv.remote", command=command)

        assert value(hub).volume == 31
        for bad in ({}, {"volume": 5, "command": "volume_up"}):
            with pytest.raises(InvalidArguments, match="exactly one of command or volume"):
                await run(hub, "media.tv.remote", **bad)

    async def test_mute_and_unmute_set_it_rather_than_toggle(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        for _ in range(2):
            await run(hub, "media.tv.remote", command="mute")
            assert value(hub).muted is True
        await run(hub, "media.tv.remote", command="unmute")

        assert value(hub).muted is False
        assert tv.buttons == []

    async def test_remote_commands_press_the_webos_buttons(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)
        pressed = {
            "pause": "PAUSE",
            "fast_forward": "FASTFORWARD",
            "ok": "ENTER",
            "settings": "MENU",
            "source": "INPUT_HUB",
            "subtitles": "CC",
            "audio_track": "SAP",
            "red": "RED",
            "7": "7",
        }

        for command in pressed:
            await run(hub, "media.tv.remote", command=command)

        assert tv.buttons == list(pressed.values())

    async def test_channel_steps(self, hub: Hub, tv: FakeTv) -> None:
        await started(hub)

        for command in ("channel_up", "channel_up", "channel_down"):
            await run(hub, "media.tv.remote", command=command)

        assert tv.channel == 2

    async def test_controls_fail_clearly_while_the_tv_is_off(self, hub: Hub) -> None:
        await started(hub)
        await run(hub, "media.tv.power", on=False)
        await eventually(lambda: not value(hub).on)

        calls: list[tuple[str, dict[str, JsonValue]]] = [
            ("media.tv.remote", {"command": "volume_up"}),
            ("media.tv.remote", {"volume": 10}),
            ("media.tv.remote", {"command": "ok"}),
            ("media.tv.open", {"app": "netflix"}),
            ("media.tv.toast", {"message": "Hello"}),
        ]
        for op, args in calls:
            with pytest.raises(OperationFailed, match=r"^the TV is off$"):
                await run(hub, op, **args)


class TestDeveloperMode:
    async def test_the_session_is_renewed_at_the_start(self, hub: Hub, site: LgSite) -> None:
        await started(hub, devmode_token="s3cret")

        await eventually(lambda: value(hub).devmode_hours_left is not None)
        assert value(hub).devmode_hours_left == 1000.0
        assert [r.url.path for r in site.requests] == [
            "/secure/ResetDevModeSession.dev",
            "/secure/CheckDevModeSession.dev",
        ]
        assert site.requests[0].url.params["sessionToken"] == "s3cret"

    async def test_an_owner_renews_it_now(self, hub: Hub, site: LgSite) -> None:
        await started(hub, devmode_token="s3cret")
        await eventually(lambda: len(site.requests) == 2)
        site.hours = "998:30:00"

        await renew(hub)

        assert value(hub).devmode_hours_left == 998.5

    async def test_a_failure_never_shows_the_token(self, hub: Hub, site: LgSite) -> None:
        site.status = 500
        await started(hub, devmode_token="s3cret")

        with pytest.raises(OperationFailed) as err:
            await renew(hub)

        assert str(err.value) == "ResetDevModeSession: HTTP 500"

    async def test_without_a_token_there_is_nothing_to_renew(self, hub: Hub, site: LgSite) -> None:
        await started(hub)

        with pytest.raises(InvalidArguments, match="no Developer Mode token"):
            await renew(hub)
        assert site.requests == []


def test_every_remote_command_is_a_state_change_or_a_button() -> None:
    assert set(COMMANDS) == STATE_COMMANDS | set(BUTTONS)
    assert not STATE_COMMANDS & set(BUTTONS)
    assert set(BUTTONS.values()) <= set(WEBOS_BUTTONS)


def test_parse_hours() -> None:
    assert parse_hours("998:55:51") == pytest.approx(998.93, abs=0.01)
    with pytest.raises(OperationFailed):
        parse_hours("GNL")


def test_magic_packet() -> None:
    packet = magic_packet("4c:22:f3:00:00:01")
    assert len(packet) == 102
    assert packet[:6] == b"\xff" * 6
    assert packet[6:12] == bytes.fromhex("4c22f3000001")


def test_the_operations_are_the_tv_s_and_the_renewal_is_a_setup_action() -> None:
    assert sorted(PLUGIN.operations) == [
        "lgtv.renew_devmode",
        "media.tv.open",
        "media.tv.power",
        "media.tv.remote",
        "media.tv.toast",
    ]
    renewal = PLUGIN.operations["lgtv.renew_devmode"].meta
    assert (renewal.setup, renewal.agent, renewal.timeout) == (True, False, 45)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
