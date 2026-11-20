"""TP-Link Tapo lights over the LAN (python-kasa, KLAP), as `tapo.light` entities.

Lights are found by broadcast discovery, plus the `hosts` in the settings. Lights seen
before are kept in the store, so they keep their entity while they are offline and come
back through rediscovery, also after a DHCP address change.

State comes from polling. The L900 strip drops its session after a few idle seconds, so the
first request after a pause takes about 1 s while python-kasa logs in again; the UI hides
the delay optimistically.
"""

import asyncio
from typing import Annotated

from pydantic import BaseModel, TypeAdapter, ValidationError
from shelter_core import (
    Color,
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

from shelter_tapo.device import LightDevice, Reading, quiet_session_expiry
from shelter_tapo.lan import DEVICE_TIMEOUT, Found, KasaLan
from shelter_tapo.light import Kelvin, Light, hex_to_hs, light_value
from shelter_tapo.settings import TapoSettings

STORE_KEY = "lights"
# One call makes up to four requests; the strip's first one after a pause logs in again.
ACTION_TIMEOUT = 20.0
HELP = (
    "Turn on Tapo app > Me > Third-Party Services > Third-Party Compatibility, "
    "or the hub cannot talk to newer lights such as the L900 strip."
)


class KnownLight(BaseModel):
    """A light this connection has seen, as the store keeps it."""

    name: str
    model: str
    host: str
    capabilities: list[str]
    effects: list[str]


_KNOWN = TypeAdapter(dict[str, KnownLight])


class Tapo(Connection[TapoSettings]):
    def __init__(self, scope: Scope, settings: TapoSettings) -> None:
        super().__init__(scope, settings)
        self._lan = KasaLan(
            settings.username.get_secret_value(),
            settings.password.get_secret_value(),
            [str(host) for host in settings.hosts],
            self.log,
        )
        self._devices: dict[str, LightDevice] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        # The last reading of each light that answered its last read.
        self._last: dict[str, Reading] = {}
        self._known: dict[str, KnownLight] = {}
        # What each entity was added with; a light that changes is added again.
        self._added: dict[str, KnownLight] = {}

    async def start(self) -> None:
        quiet_session_expiry()
        self._known = await self._load_known()
        found = await self._lan.discover()
        for device in found.lights:
            await self._adopt(device)
        for key, info in self._known.items():
            if key not in self._devices:
                self.log.warning("%s (%s) not found, keeping it as offline", key, info.name)
                self._add_entity(key, info)
                self.entities[key].offline()
        self._log_refused(found)
        if not self._known:
            if found.refused:
                raise OperationFailed(
                    f"{len(found.refused)} Tapo light(s) refused this login: check the "
                    f"username and password. {HELP}"
                )
            raise OperationFailed(f"no Tapo lights found. {HELP}")
        await self._save_known()
        # A light that cannot be read now is offline; it does not fail the start.
        await asyncio.gather(*(self._refresh(k) for k in self._devices), return_exceptions=True)
        self.every(self.settings.poll_seconds, self.poll, now=False)
        self.every(self.settings.rediscover_seconds, self.rediscover, now=False)

    async def stop(self) -> None:
        await asyncio.gather(*(self._close(device) for device in self._devices.values()))

    # -- finding lights --

    async def _load_known(self) -> dict[str, KnownLight]:
        stored = await self.store.get(STORE_KEY)
        if stored is None:
            return {}
        try:
            return _KNOWN.validate_python(stored)
        except ValidationError as err:
            self.log.warning("forgetting the stored lights, they do not read: %s", err)
            return {}

    async def _save_known(self) -> None:
        await self.store.set(STORE_KEY, _KNOWN.dump_python(self._known, mode="json"))

    def _log_refused(self, found: Found) -> None:
        """With two Tapo connections (two accounts), each finds every light and the other
        account's lights refuse its login. Only a light this connection had is worth a
        warning."""
        hosts = {info.host for info in self._known.values()}
        for host, reason in found.refused.items():
            if host in hosts:
                self.log.warning("light at %s now refuses this login: %s", host, reason)
            else:
                self.log.debug("not this account's: Tapo device at %s (%s)", host, reason)

    async def _adopt(self, device: LightDevice) -> None:
        lock = self._locks.setdefault(device.key, asyncio.Lock())
        old = self._devices.get(device.key)
        if old is not None and old is not device:
            async with lock:  # not under a call in flight on the old one
                await self._close(old)
        self._devices[device.key] = device
        info = KnownLight(
            name=device.name,
            model=device.model,
            host=device.host,
            capabilities=sorted(device.capabilities),
            effects=list(device.effects),
        )
        if self._added.get(device.key) != info:
            self.log.info("light %s: %s at %s", device.key, device.name, device.host)
            self._add_entity(device.key, info)
        self._known[device.key] = info

    def _add_entity(self, key: str, info: KnownLight) -> None:
        # Everyone at home may switch the lights; an owner can hide one from guests.
        self.entities.add(
            key,
            Light,
            info.name,
            capabilities=info.capabilities,
            options={"effects": info.effects} if info.effects else None,
            guests=True,
        )
        self._added[key] = info

    async def _close(self, device: LightDevice) -> None:
        try:
            async with asyncio.timeout(DEVICE_TIMEOUT):
                await device.close()
        except Exception as err:
            self.log.debug("closing %s: %s", device.key, describe_error(err))

    async def rediscover(self) -> None:
        """Look again for lights that are missing or stopped answering."""
        missing = {k for k in self._known if k not in self._devices or k not in self._last}
        if not missing:
            return
        found = await self._lan.discover()
        waiting = list(found.lights)
        try:
            while waiting:
                device = waiting[0]
                if device.key in missing or device.key not in self._known:
                    await self._adopt(device)
                    waiting.pop(0)
                    try:
                        await self._refresh(device.key)
                    except Exception as err:
                        self.log.debug(
                            "%s found but not readable: %s", device.key, describe_error(err)
                        )
                else:
                    waiting.pop(0)
                    await self._close(device)
        finally:
            # Cancelled partway (the connection stops): no connection to a light is left open.
            await asyncio.gather(*(self._close(device) for device in waiting))
        self._log_refused(found)
        await self._save_known()
        if still := sorted(k for k in missing if k not in self._last):
            raise OperationFailed(f"not reachable: {', '.join(still)}")

    # -- state --

    async def poll(self) -> None:
        keys = list(self._devices)
        results = await asyncio.gather(*(self._refresh(k) for k in keys), return_exceptions=True)
        failed = [
            f"{key}: {describe_error(result)}"
            for key, result in zip(keys, results, strict=True)
            if isinstance(result, BaseException)
        ]
        if failed:
            raise OperationFailed("; ".join(failed))

    async def _refresh(self, key: str) -> None:
        try:
            async with self._locks[key], asyncio.timeout(DEVICE_TIMEOUT):
                await self._read(key)
        except Exception:
            self._last.pop(key, None)
            self.entities[key].offline()
            raise

    async def _read(self, key: str) -> None:
        """Read one light and set its value. Hold its lock."""
        device = self._devices[key]
        reading = await device.read()
        self._last[key] = reading
        self.entities[key].set(light_value(reading, device.capabilities))

    # -- operations --

    def _device(self, light: Ref[Light]) -> LightDevice:
        device = self._devices.get(light.local_id)
        if device is None:
            raise OperationFailed(f"{light.entity.name} is offline")
        return device

    @action(
        "Change a light. Only the given fields change: on/off, color (#rrggbb), "
        "brightness (0-100), color temperature in kelvin, or a built-in effect.",
        guests=True,
        timeout=ACTION_TIMEOUT,
    )
    async def set_light(
        self,
        light: Ref[Light],
        on: bool | None = None,
        color: Color | None = None,
        brightness: Percent | None = None,
        color_temp: Kelvin | None = None,
        effect: Annotated[str, Option("effects")] | None = None,
    ) -> None:
        device = self._device(light)
        caps = device.capabilities
        for value, cap in (
            (color, "color"),
            (color_temp, "color_temp"),
            (brightness, "brightness"),
        ):
            if value is not None and cap not in caps:
                raise InvalidArguments(f"{light.entity.name} does not support {cap}")
        if brightness == 0:  # a light at 0 % is a light that is off
            on, brightness = False, None

        async with self._locks[device.key]:
            last = self._last.get(device.key)
            if on is False:
                await device.set_state(on=False)
            elif effect is not None:
                await device.set_effect(effect, brightness)
                if not (last and last.on):
                    await device.set_state(on=True)
            else:
                hue = saturation = temp = None
                if color is not None:
                    hue, saturation = hex_to_hs(color)
                    temp = 0 if "color_temp" in caps else None  # 0 is color mode
                if color_temp is not None:
                    low, high = device.temp_range or (color_temp, color_temp)
                    temp = min(max(color_temp, low), high)
                if (color or color_temp) and last and last.effect:
                    await device.set_effect(None)
                if any(v is not None for v in (on, brightness, hue, temp)):
                    await device.set_state(
                        on=on,
                        brightness=brightness,
                        hue=hue,
                        saturation=saturation,
                        color_temp=temp,
                    )
            await self._read(device.key)

    @action(
        "Turn a light on if it is off, or off if it is on.", guests=True, timeout=ACTION_TIMEOUT
    )
    async def toggle(self, light: Ref[Light]) -> None:
        device = self._device(light)
        async with self._locks[device.key]:
            last = self._last.get(device.key) or await device.read()
            await device.set_state(on=not last.on)
            await self._read(device.key)


PLUGIN = Plugin(
    "tapo",
    "TP-Link Tapo",
    Tapo,
    types=[Light],
    guidance=(
        "Tapo lights change with tapo.set_light. A running effect overrides color and "
        "brightness; to go back to a plain light, set a color or a color_temp."
    ),
    # Broadcast, then probes of the given hosts, then a read of each light.
    start_timeout=60.0,
)
