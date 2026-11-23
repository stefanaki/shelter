"""LG webOS TVs (aiowebostv), as `tv` entities: power (Wake-on-LAN to turn on), apps,
inputs, the remote, toasts, and live state.

The connection keeps one WebSocket open while the TV is on; the TV pushes changes (power,
app, volume) through subscriptions. While the TV is off, it tries to connect every few
seconds, so turning the TV on with its own remote shows up quickly.
"""

import asyncio
import contextlib
from collections.abc import Generator
from typing import Annotated, Any, cast

from aiowebostv.exceptions import WebOsTvError
from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import (
    Connection,
    InvalidArguments,
    OperationFailed,
    Option,
    Percent,
    Plugin,
    Ref,
    Scope,
    action,
    describe_error,
)
from shelter_core.tv import Command, Message, Television, Tv, TvApp, TvInput

from shelter_lgtv import devmode
from shelter_lgtv.driver import (
    NotConnected,
    PairingRejected,
    TvInputInfo,
    TvSnapshot,
    WebOsDriver,
)
from shelter_lgtv.remote import BUTTONS
from shelter_lgtv.settings import LgTvSettings

LOCAL_ID = "tv"
STORE_APPS = "apps"
RECONNECT_SECONDS = 5.0
PAIRING_RETRY_SECONDS = 300.0
FIRST_CONNECT_TIMEOUT = 8.0
WAKE_WAIT_SECONDS = 3.0
DISCONNECT_TIMEOUT = 5.0
DEVMODE_RENEW_SECONDS = 24 * 3600
CAPABILITIES = (
    "power",
    "app_launch",
    "toast",
    "volume",
    "mute",
    "media",
    "remote",
    "input",
    "channels",
)

_APPS = TypeAdapter(dict[str, str])


def tv_error(err: WebOsTvError) -> str:
    """What the TV said, e.g. "500 Application error", not the whole response."""
    response = err.args[0] if err.args else None
    if isinstance(response, dict):
        said = cast(dict[str, Any], response).get("error")
        if said:
            return str(said)
    return describe_error(err)


class LgTv(Connection[LgTvSettings], Tv):
    def __init__(self, scope: Scope, settings: LgTvSettings) -> None:
        super().__init__(scope, settings)
        key = settings.client_key.get_secret_value() if settings.client_key else None
        self._driver = WebOsDriver(settings.host, settings.mac, key)
        self._kick = asyncio.Event()  # reconnect now instead of waiting
        self._on = asyncio.Event()
        self._apps: dict[str, str] = {}
        self._inputs: tuple[TvInputInfo, ...] = ()
        self._devmode_hours_left: float | None = None
        self._pairing_problem: str | None = None
        # The capabilities and options the entity was last added with.
        self._added: tuple[tuple[str, ...], dict[str, list[str]]] | None = None

    async def start(self) -> None:
        self._apps = await self._load_apps()
        self._driver.on_change(self._publish)
        await self._publish()
        # Connect now if the TV is on, so the start ends with live state; else the loop does.
        with contextlib.suppress(Exception):
            async with asyncio.timeout(FIRST_CONNECT_TIMEOUT):
                await self._connect()
        self.spawn(self._connection_loop())
        if self.settings.devmode_token:
            self.every(DEVMODE_RENEW_SECONDS, self.renew_devmode_session)

    async def stop(self) -> None:
        try:
            async with asyncio.timeout(DISCONNECT_TIMEOUT):
                await self._driver.disconnect()
        except Exception as err:
            self.log.debug("disconnecting: %s", describe_error(err))

    async def health(self) -> str | None:
        return self._pairing_problem

    # -- connection and state --

    async def _load_apps(self) -> dict[str, str]:
        """App names, kept so the card lists them while the TV is off."""
        stored = await self.store.get(STORE_APPS)
        if stored is None:
            return {}
        try:
            return _APPS.validate_python(stored)
        except ValidationError as err:
            self.log.warning("forgetting the stored apps, they do not read: %s", err)
            return {}

    async def _connect(self) -> None:
        if self._driver.connected:
            return
        await self._driver.connect()
        self._pairing_problem = None
        key = self._driver.client_key
        stored = self.settings.client_key
        if key and (stored is None or stored.get_secret_value() != key):
            await self.save_settings(client_key=key)
            self.log.info("paired with the TV; key saved")
        await self._publish()

    async def _connection_loop(self) -> None:
        failing = False
        while True:
            delay = RECONNECT_SECONDS
            try:
                await self._connect()
                if failing:
                    self.log.info("connected to the TV")
                failing = False
                await self._driver.wait_closed()
                self.log.debug("TV connection closed")
            except PairingRejected as err:
                self._pairing_problem = (
                    f"the TV refused pairing ({err}); accept the prompt on the TV"
                )
                self.log.error("%s", self._pairing_problem)
                delay = PAIRING_RETRY_SECONDS
            except Exception as err:
                if not failing:
                    self.log.debug("TV not reachable: %s", describe_error(err))
                failing = True
            await self._publish()
            self._kick.clear()
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(delay):
                    await self._kick.wait()

    async def _publish(self) -> None:
        snap = self._driver.snapshot()
        new_apps = bool(snap.apps) and snap.apps != self._apps
        if new_apps:
            self._apps = dict(snap.apps)
        if snap.inputs:
            self._inputs = snap.inputs
        self._add_entity()
        self.entities[LOCAL_ID].set(self._value(snap))
        if snap.on:
            self._on.set()
        else:
            self._on.clear()
        # Saved after the value is set, so a later publish cannot be overtaken by this one.
        if new_apps:
            apps: dict[str, JsonValue] = dict(self._apps.items())
            await self.store.set(STORE_APPS, apps)

    def _add_entity(self) -> None:
        """Add the entity, again whenever its apps or inputs change."""
        caps = CAPABILITIES + (("wake",) if self.settings.mac else ())
        options: dict[str, list[str]] = {}
        if self._apps:
            options["apps"] = sorted(self._apps)
        if self._inputs:
            options["inputs"] = [i.id for i in self._inputs]
        if self._added == (caps, options):
            return
        self.entities.add(
            LOCAL_ID, Television, self.settings.name, capabilities=caps, options=options
        )
        self._added = (caps, options)

    def _value(self, snap: TvSnapshot) -> Television:
        apps = sorted(self._apps.items(), key=lambda kv: kv[1].casefold())
        on = snap.on
        return Television(
            on=on,
            app=snap.app if on else None,
            app_name=self._app_name(snap) if on and snap.app else None,
            volume=snap.volume,
            muted=snap.muted,
            sound_output=snap.sound_output,
            apps=tuple(TvApp(id=app_id, name=title) for app_id, title in apps),
            inputs=tuple(
                TvInput(id=i.id, name=i.name, connected=i.connected) for i in self._inputs
            ),
            input=next((i.id for i in self._inputs if on and i.app_id == snap.app), None),
            devmode_hours_left=self._devmode_hours_left,
            address=self.settings.host,
        )

    def _app_name(self, snap: TvSnapshot) -> str | None:
        """Input apps (com.webos.app.hdmi1) are not in the app list: use the input's name."""
        if snap.app in self._apps:
            return self._apps[snap.app]
        shown = next((i for i in self._inputs if i.app_id == snap.app), None)
        return shown.name if shown else snap.app

    # -- operations --

    def _is_on(self) -> bool:
        return self._driver.connected and self._driver.snapshot().on

    def _require_on(self) -> None:
        if not self._is_on():
            raise OperationFailed("the TV is off")

    @contextlib.contextmanager
    def _command(self, what: str) -> Generator[None]:
        """The TV's own errors as a plain message, e.g. "500 Application error"."""
        self._require_on()
        try:
            yield
        except NotConnected:
            raise OperationFailed("the TV is off") from None
        except WebOsTvError as err:
            raise OperationFailed(f"the TV didn't {what}: {tv_error(err)}") from None

    async def power(self, tv: Ref[Television], on: bool) -> None:
        if not on:
            if self._is_on():
                with self._command("turn off"):
                    await self._driver.power_off()
            return
        while not self._is_on():
            if not (self._driver.connected or self.settings.mac):
                raise OperationFailed("the TV is off and no MAC address is set up for Wake-on-LAN")
            self._on.clear()  # set again by _publish once the TV reports it is on
            if self._driver.connected:  # Active Standby: the TV still answers
                with contextlib.suppress(Exception):
                    await self._driver.power_on()
            if self.settings.mac:
                await self._driver.wake()
            self._kick.set()
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(WAKE_WAIT_SECONDS):
                    await self._on.wait()

    async def open(
        self,
        tv: Ref[Television],
        app: Annotated[str, Option("apps")] | None = None,
        input: Annotated[str, Option("inputs")] | None = None,
    ) -> None:
        if app is not None and input is None:
            with self._command(f"open {app}"):
                await self._driver.launch(app)
        elif input is not None and app is None:
            with self._command(f"switch to {input}"):
                await self._driver.set_input(input)
        else:
            raise InvalidArguments("give exactly one of app or input")

    async def toast(self, tv: Ref[Television], message: Message) -> None:
        with self._command("show the message"):
            await self._driver.toast(message)

    async def remote(
        self,
        tv: Ref[Television],
        command: Command | None = None,
        volume: Percent | None = None,
    ) -> None:
        if (command is None) == (volume is None):
            raise InvalidArguments("give exactly one of command or volume")
        with self._command(f"press {command}" if command else "set the volume"):
            match command:
                case None:
                    assert volume is not None
                    await self._driver.set_volume(volume)
                case "volume_up" | "volume_down":
                    await self._driver.volume_step(command == "volume_up")
                case "mute" | "unmute":
                    await self._driver.set_mute(command == "mute")
                case "channel_up" | "channel_down":
                    await self._driver.channel_step(command == "channel_up")
                case _:
                    await self._driver.button(BUTTONS[command])

    # -- Developer Mode --

    @action("Renew the TV's Developer Mode session now.", agent=False, timeout=45)
    async def renew_devmode(self, tv: Ref[Television]) -> None:
        await self.renew_devmode_session()

    async def renew_devmode_session(self) -> None:
        if not self.settings.devmode_token:
            raise InvalidArguments("no Developer Mode token is set up")
        token = self.settings.devmode_token.get_secret_value()
        self._devmode_hours_left = await devmode.renew(self.http, token)
        self.log.info("Developer Mode renewed: %.0f h left", self._devmode_hours_left)
        await self._publish()


PLUGIN = Plugin(
    "lgtv",
    "LG webOS TV",
    LgTv,
    guidance=(
        "tv.remote acts on whatever app is on the TV's screen. A film started with media.play "
        "is controlled through its media player (screen.*) instead. tv.open takes one of the "
        "app or input ids its parameters list."
    ),
    # The first connect, under its own shorter timeout, then the store.
    start_timeout=20.0,
)
