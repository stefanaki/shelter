"""TP-Link Tapo devices over the LAN (python-kasa, KLAP). One connection is one device.

The connection finds its device by MAC, so it follows a DHCP address change. A device
that is not found, refuses the login or does not answer fails the start; the kernel's
backoff tries again.

State comes from polling. The L900 strip drops its session after a few idle seconds, so the
first request after a pause takes about 1 s while python-kasa logs in again; the UI hides
the delay optimistically.
"""

import asyncio
import logging
from collections.abc import Mapping, Sequence
from typing import Annotated

from kasa import Device
from pydantic import Field
from shelter_core import (
    Color,
    Connection,
    OperationFailed,
    Option,
    Percent,
    Plugin,
    Range,
    Ref,
    Scope,
    action,
    describe_error,
)

from shelter_tapo.lan import DEVICE_TIMEOUT, KasaLan, close, quiet_session_expiry, scan
from shelter_tapo.light import LOCAL_ID, KasaLight, Light
from shelter_tapo.settings import TapoSettings

# One call makes up to four requests; the strip's first one after a pause logs in again.
ACTION_TIMEOUT = 20.0


class Tapo(Connection[TapoSettings]):
    def __init__(self, scope: Scope, settings: TapoSettings) -> None:
        super().__init__(scope, settings)
        self._lan = KasaLan(
            settings.username.get_secret_value(), settings.password.get_secret_value(), self.log
        )
        self._lock = asyncio.Lock()
        self._device: Device | None = None
        self._light: KasaLight | None = None

    async def start(self) -> None:
        quiet_session_expiry()
        light = await self._find()
        # Everyone at home may switch the lights; an owner can hide one from guests.
        self.entities.add(
            LOCAL_ID,
            Light,
            light.name,
            capabilities=light.capabilities,
            options=light.options,
            ranges=light.ranges,
            guests=True,
        )
        self.entities[LOCAL_ID].set(light.value())
        self.every(self.settings.poll_seconds, self.poll, now=False)

    async def stop(self) -> None:
        if self._device is not None:
            await close(self._device, self.log)

    async def _find(self) -> KasaLight:
        host = self.settings.host
        device = await self._lan.find(self.settings.mac, str(host) if host else None)
        light = KasaLight.of(device)
        if light is None:
            await close(device, self.log)
            raise OperationFailed(f"{device.model} at {device.host} is not a light")
        self.log.info("%s: %s at %s", self.settings.mac, device.model, device.host)
        # Held before the old one closes, so a cancellation leaves neither open.
        old, self._device, self._light = self._device, device, light
        if old is not None:
            await close(old, self.log)
        return light

    async def poll(self) -> None:
        async with self._lock:
            try:
                await self._read()
            except Exception:
                self.entities[LOCAL_ID].offline()
                # Its address may have changed: find it again before reporting the failure.
                if (light := await self._found_again()) is None:
                    raise
                self.entities[LOCAL_ID].set(light.value())  # finding it read it

    async def _found_again(self) -> KasaLight | None:
        try:
            return await self._find()
        except Exception as err:
            self.log.debug("not found again: %s", describe_error(err))
            return None

    async def _read(self) -> None:
        """Read the device and set its entities. Hold the lock."""
        device, light = self._device, self._light
        assert device is not None and light is not None
        async with asyncio.timeout(DEVICE_TIMEOUT):
            await device.update()
        self.entities[LOCAL_ID].set(light.value())

    def _kasa_light(self) -> KasaLight:
        assert self._light is not None, "operations run only after start"
        return self._light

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
        color_temp: Annotated[
            int, Range("color_temp"), Field(description="Color temperature in kelvin")
        ]
        | None = None,
        effect: Annotated[str, Option("effects")] | None = None,
    ) -> None:
        async with self._lock:
            await self._kasa_light().change(
                on=on, color=color, brightness=brightness, color_temp=color_temp, effect=effect
            )
            await self._read()

    @action(
        "Turn a light on if it is off, or off if it is on.", guests=True, timeout=ACTION_TIMEOUT
    )
    async def toggle(self, light: Ref[Light]) -> None:
        async with self._lock:
            await self._kasa_light().toggle()
            await self._read()


async def _suggestions() -> Mapping[str, Sequence[tuple[str, str]]]:
    found = await scan(logging.getLogger(__name__))
    return {"mac": [(d.mac, f"{d.model} at {d.host} ({d.mac})") for d in found]}


PLUGIN = Plugin(
    "tapo",
    "TP-Link Tapo",
    Tapo,
    types=[Light],
    guidance=(
        "Tapo lights change with tapo.set_light. A running effect overrides color and "
        "brightness; to go back to a plain light, set a color or a color_temp."
    ),
    # A broadcast, a probe of the given host, then a login and a read.
    start_timeout=45.0,
    suggestions=_suggestions,
)
