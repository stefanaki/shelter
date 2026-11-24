"""One LG webOS TV (aiowebostv).

The connection keeps one WebSocket open while the TV is on; the TV pushes changes (power,
app, volume) through subscriptions. While the TV is off, it tries to connect every few
seconds, so turning the TV on with its own remote shows up quickly.
"""

import asyncio
import contextlib

from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import Connection, ConnectionHost, InvalidArguments, action, describe_error
from shelter_media.tv import TvApp, TvInput

from shelter_lgtv import devmode
from shelter_lgtv.driver import PairingRejected, TvInputInfo, TvSnapshot, WebOsDriver
from shelter_lgtv.entities import LgTvFeatures, LgTvState, Television
from shelter_lgtv.settings import LgTvSettings

LOCAL_ID = "tv"
STORE_APPS = "apps"
RECONNECT_SECONDS = 5.0
PAIRING_RETRY_SECONDS = 300.0
FIRST_CONNECT_TIMEOUT = 8.0
DISCONNECT_TIMEOUT = 5.0
DEVMODE_RENEW_SECONDS = 24 * 3600

_APPS = TypeAdapter(dict[str, str])


class LgTv(Connection[LgTvSettings]):
    def __init__(self, host: ConnectionHost[LgTvSettings]) -> None:
        super().__init__(host)
        key = self.settings.client_key.get_secret_value() if self.settings.client_key else None
        self._driver = WebOsDriver(self.settings.host, self.settings.mac, key)
        self._kick = asyncio.Event()  # reconnect now instead of waiting
        self._tv = Television(LOCAL_ID, self.settings.name, self._driver, self._kick.set)
        self._apps: dict[str, str] = {}
        self._inputs: tuple[TvInputInfo, ...] = ()
        # The last level the TV reported, kept while it is off: None would mean it has none.
        self._volume: int | None = None
        self._muted: bool | None = None
        self._devmode_hours_left: float | None = None
        self._pairing_problem: str | None = None

    async def start(self) -> None:
        self._apps = await self._load_apps()
        self._keep_last_levels()
        self.add(self._tv)
        self._driver.on_change(self._publish)
        await self._publish()
        # Connect now if the TV is on, so the start ends with live state; else the loop does.
        with contextlib.suppress(Exception):
            async with asyncio.timeout(FIRST_CONNECT_TIMEOUT):
                await self._connect()
        self.spawn(self._connection_loop())
        if self.settings.devmode_token:
            self.every(DEVMODE_RENEW_SECONDS, self.renew_devmode)

    async def stop(self) -> None:
        try:
            async with asyncio.timeout(DISCONNECT_TIMEOUT):
                await self._driver.disconnect()
        except Exception as err:
            self.log.debug("disconnecting: %s", describe_error(err))

    async def health(self) -> str | None:
        return self._pairing_problem

    def _keep_last_levels(self) -> None:
        """Volume and mute from the run before, so a TV that is off still shows it has them."""
        last = self.hub.state(f"{self.id}.{LOCAL_ID}")
        if last is not None and isinstance(last.value, LgTvState):
            self._volume, self._muted = last.value.volume, last.value.muted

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
        if snap.volume is not None:
            self._volume = snap.volume
        if snap.muted is not None:
            self._muted = snap.muted
        self._tv.show(self._state(snap))
        # Saved after the state is set, so a later publish cannot be overtaken by this one.
        if new_apps:
            apps: dict[str, JsonValue] = dict(self._apps.items())
            await self.store.set(STORE_APPS, apps)

    def _state(self, snap: TvSnapshot) -> LgTvState:
        apps = sorted(self._apps.items(), key=lambda kv: kv[1].casefold())
        on = snap.on
        return LgTvState(
            on=on,
            app=snap.app if on else None,
            app_name=self._app_name(snap) if on and snap.app else None,
            volume=self._volume,
            muted=self._muted,
            sound_output=snap.sound_output,
            apps=tuple(TvApp(id=app_id, name=title) for app_id, title in apps),
            inputs=tuple(
                TvInput(id=i.id, name=i.name, connected=i.connected) for i in self._inputs
            ),
            input=next((i.id for i in self._inputs if on and i.app_id == snap.app), None),
            address=self.settings.host,
            devmode_hours_left=self._devmode_hours_left,
            features=LgTvFeatures(wake=self._driver.wakes),
        )

    def _app_name(self, snap: TvSnapshot) -> str | None:
        """Input apps (com.webos.app.hdmi1) are not in the app list: use the input's name."""
        if snap.app in self._apps:
            return self._apps[snap.app]
        shown = next((i for i in self._inputs if i.app_id == snap.app), None)
        return shown.name if shown else snap.app

    @action("Renew Developer Mode now (needs the token)", setup=True, timeout=45)
    async def renew_devmode(self) -> None:
        if not self.settings.devmode_token:
            raise InvalidArguments("no Developer Mode token is set up")
        token = self.settings.devmode_token.get_secret_value()
        self._devmode_hours_left = await devmode.renew(self.http, token)
        self.log.info("Developer Mode renewed: %.0f h left", self._devmode_hours_left)
        await self._publish()
