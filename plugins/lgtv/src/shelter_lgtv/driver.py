"""The device layer of the lgtv plugin: one connection to one LG webOS TV.

`WebOsDriver` wraps aiowebostv, which keeps a WebSocket open and pushes state through
subscriptions.
"""

import asyncio
import contextlib
import logging
import socket
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, cast

from aiowebostv import WebOsClient, WebOsTvPairError

CONNECT_TIMEOUT = 10.0
DISCONNECT_TIMEOUT = 5.0

_log = logging.getLogger(__name__)


class PairingRejected(Exception):
    """The TV refused our client key, or nobody accepted the prompt on screen."""


class NotConnected(Exception):
    pass


@dataclass(frozen=True, slots=True)
class TvInputInfo:
    id: str  # HDMI_1
    name: str
    connected: bool
    app_id: str  # com.webos.app.hdmi1: the app on screen while this input shows


@dataclass(frozen=True, slots=True)
class TvSnapshot:
    on: bool
    app: str | None = None
    volume: int | None = None
    muted: bool | None = None
    sound_output: str | None = None
    apps: Mapping[str, str] = field(default_factory=dict[str, str])  # app id -> title
    inputs: tuple[TvInputInfo, ...] = ()


OFF = TvSnapshot(on=False)


def magic_packet(mac: str) -> bytes:
    digits = mac.replace(":", "").replace("-", "")
    return b"\xff" * 6 + bytes.fromhex(digits) * 16


def send_wol(mac: str, host: str) -> None:
    """Wake-on-LAN to the global and the /24 broadcast ('Turn on via Wi-Fi' must be on)."""
    payload = magic_packet(mac)
    subnet = ".".join([*host.split(".")[:3], "255"])
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for addr in dict.fromkeys(("255.255.255.255", subnet)):
            for port in (9, 7):
                with contextlib.suppress(OSError):  # e.g. host is a name, not an address
                    s.sendto(payload, (addr, port))


class WebOsDriver:
    def __init__(self, host: str, mac: str, client_key: str | None) -> None:
        self._host, self._mac, self._key = host, mac, client_key
        self._client: WebOsClient | None = None
        self._callbacks: list[Callable[[], Awaitable[None]]] = []

    @property
    def connected(self) -> bool:
        return self._client is not None and self._client.is_connected()

    @property
    def wakes(self) -> bool:
        """Wake-on-LAN can turn the TV on: its MAC address is known."""
        return bool(self._mac)

    @property
    def client_key(self) -> str | None:
        """Set after pairing. The TV shows a prompt when we connect without one."""
        return self._client.client_key if self._client else self._key

    def on_change(self, callback: Callable[[], Awaitable[None]]) -> None:
        self._callbacks.append(callback)

    def snapshot(self) -> TvSnapshot:
        if not self.connected or self._client is None:
            return OFF
        st = self._client.tv_state
        apps: dict[str, Any] = st.apps
        return TvSnapshot(
            on=st.is_on,
            app=st.current_app_id or None,
            volume=st.volume,
            muted=st.muted,
            sound_output=st.sound_output,
            apps={app_id: str(info.get("title") or app_id) for app_id, info in apps.items()},
            inputs=tuple(_input(i) for i in st.inputs.values()),
        )

    async def _changed(self, _state: Any) -> None:
        # An error escaping here ends aiowebostv's callback task, and with it the updates.
        for cb in self._callbacks:
            try:
                await cb()
            except Exception:
                _log.exception("handling a TV state update")

    async def connect(self) -> None:
        """Connect and subscribe. Raises when the TV is unreachable, PairingRejected if refused."""
        if self._client is None:
            self._client = WebOsClient(self._host, client_key=self._key)
            await self._client.register_state_update_callback(self._changed)
        try:
            async with asyncio.timeout(CONNECT_TIMEOUT):
                await self._client.connect()
        except WebOsTvPairError as err:
            raise PairingRejected(str(err)) from err
        except BaseException:
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(DISCONNECT_TIMEOUT):
                    await self._client.disconnect()
            raise

    async def wait_closed(self) -> None:
        """Return when the connection drops (the TV turned off or left the network)."""
        if self._client is None:
            return
        task = cast("asyncio.Task[None] | None", self._client.connect_task)  # pyright: ignore[reportUnknownMemberType]
        if task is not None and not task.done():
            await asyncio.wait({task})

    async def disconnect(self) -> None:
        if self._client is not None:
            await self._client.disconnect()

    async def wake(self) -> None:
        await asyncio.to_thread(send_wol, self._mac, self._host)

    def _require(self) -> WebOsClient:
        if self._client is None or not self.connected:
            raise NotConnected("the TV is not connected")
        return self._client

    async def power_on(self) -> None:
        """Turn on from Active Standby, while still connected."""
        await self._require().power_on()

    async def power_off(self) -> None:
        await self._require().power_off()

    async def launch(self, app_id: str) -> None:
        await self._require().launch_app(app_id)

    async def toast(self, message: str) -> None:
        await self._require().send_message(message)

    async def set_volume(self, level: int) -> None:
        await self._require().set_volume(level)

    async def volume_step(self, up: bool) -> None:
        c = self._require()
        await (c.volume_up() if up else c.volume_down())

    async def set_mute(self, muted: bool) -> None:
        await self._require().set_mute(muted)

    async def button(self, name: str) -> None:
        """Press a remote button, by its webOS name (UP, ENTER, PLAY, …)."""
        await self._require().button(name)

    async def set_input(self, input_id: str) -> None:
        await self._require().set_input(input_id)

    async def channel_step(self, up: bool) -> None:
        c = self._require()
        await (c.channel_up() if up else c.channel_down())


def _input(info: dict[str, Any]) -> TvInputInfo:
    input_id = str(info.get("id", ""))
    return TvInputInfo(
        id=input_id,
        name=str(info.get("label") or input_id),
        connected=bool(info.get("connected")),
        app_id=str(info.get("appId", "")),
    )
