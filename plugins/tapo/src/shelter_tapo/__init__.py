"""TP-Link Tapo devices over the LAN (python-kasa, KLAP). One connection is one Tapo account.

The connection finds every device that accepts its login, by broadcast and then at the
`hosts` in its settings. Each light is an entity. The store keeps every light seen, so a
light that is missing keeps its entity, offline, and the `rediscover` job adopts it when it
answers again, also at a new address after a DHCP change.

State comes from polling. The L900 strip drops its session after a few idle seconds, so the
first request after a pause takes about 1 s while python-kasa logs in again; the UI hides
the delay optimistically.
"""

import asyncio
from collections.abc import Sequence
from dataclasses import dataclass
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

from shelter_tapo.known import KnownLight, load_known, save_known
from shelter_tapo.lan import (
    DEVICE_TIMEOUT,
    HELP,
    KasaLan,
    Refused,
    bare_mac,
    close,
    close_all,
    device_key,
    quiet_session_expiry,
)
from shelter_tapo.light import KasaLight, Light
from shelter_tapo.settings import TapoSettings

# One call makes up to four requests; the strip's first one after a pause logs in again.
ACTION_TIMEOUT = 20.0


@dataclass(frozen=True, slots=True)
class Held:
    """A light found on the LAN, and the device python-kasa reaches it through."""

    device: Device
    light: KasaLight


class Tapo(Connection[TapoSettings]):
    def __init__(self, scope: Scope, settings: TapoSettings) -> None:
        super().__init__(scope, settings)
        self._lan = KasaLan(
            settings.username.get_secret_value(),
            settings.password.get_secret_value(),
            [str(host) for host in settings.hosts],
            self.log,
        )
        self._known: dict[str, KnownLight] = {}
        self._held: dict[str, Held] = {}
        # The MACs of this account's devices that are not lights; discovery skips them.
        self._ignored: set[str] = set()
        self._locks: dict[str, asyncio.Lock] = {}
        # The held lights whose last read answered.
        self._answering: set[str] = set()

    async def start(self) -> None:
        quiet_session_expiry()
        self._known = await load_known(self.store, self.log)
        # Known lights first, so the cards keep their order whichever light answers first.
        for key, known in self._known.items():
            self.entities.add(key, Light, known.name, guests=True)
        found = await self._lan.discover()
        await self._adopt_all(found.devices)
        for key, known in self._known.items():
            if key not in self._held:
                self.log.warning("%s (%s) not found, keeping it offline", key, known.name)
                self.entities[key].offline()
        self._log_refused(found.refused)
        if not self._known:
            raise OperationFailed(_nothing_found(found.refused))
        await save_known(self.store, self._known)
        self.every(self.settings.poll_seconds, self.poll, now=False)
        self.every(self.settings.rediscover_seconds, self.rediscover, now=False)

    async def stop(self) -> None:
        await close_all((held.device for held in self._held.values()), self.log)

    # -- finding lights --

    async def _adopt_all(self, devices: Sequence[Device]) -> None:
        # By name, so new lights get their cards in the same order whichever answers first.
        pending = sorted(devices, key=lambda d: d.alias or d.model)
        try:
            while pending:
                await self._adopt(pending[0])
                pending.pop(0)
        finally:
            # Cancelled partway (the connection stops): the devices not held are let go.
            held = [h.device for h in self._held.values()]
            await close_all((d for d in pending if all(d is not h for h in held)), self.log)

    async def _adopt(self, device: Device) -> None:
        light = KasaLight.of(device)
        if light is None:
            self.log.info("ignoring %s at %s: not a light", device.model, device.host)
            self._ignored.add(bare_mac(device.mac))
            await close(device, self.log)
            return
        key = device_key(device.model, device.mac)
        # Not under a call in flight on the device it replaces.
        async with self._locks.setdefault(key, asyncio.Lock()):
            old = self._held.get(key)
            self._held[key] = Held(device, light)
            # Everyone at home may switch the lights; an owner can hide one from guests.
            self.entities.add(
                key,
                Light,
                light.name,
                capabilities=light.capabilities,
                options=light.options,
                ranges=light.ranges,
                guests=True,
            )
            self.entities[key].set(light.value())  # the login read it
            self._answering.add(key)
            self._known[key] = KnownLight(mac=device.mac, name=light.name, model=device.model)
            self.log.info("light %s: %s at %s", key, light.name, device.host)
            if old is not None:
                await close(old.device, self.log)

    def _log_refused(self, refused: Sequence[Refused]) -> None:
        """With two accounts, each connection sees the other's devices refuse its login.
        Only a device this connection knew is worth a warning."""
        known = {bare_mac(k.mac) for k in self._known.values()}
        for r in refused:
            if bare_mac(r.mac) in known:
                self.log.warning("%s at %s now refuses this login: %s", r.model, r.host, r.reason)
            else:
                self.log.debug("not this account's: %s at %s (%s)", r.model, r.host, r.reason)

    async def rediscover(self) -> None:
        """Look again for lights that are missing or stopped answering, and for new ones."""
        before = dict(self._known)
        answering = [self._held[k].device.mac for k in self._answering]
        found = await self._lan.discover(skip=[*answering, *self._ignored])
        await self._adopt_all(found.devices)
        self._log_refused(found.refused)
        if self._known != before:
            await save_known(self.store, self._known)
        if missing := sorted(k for k in self._known if k not in self._answering):
            raise OperationFailed(f"not reachable: {', '.join(missing)}")

    # -- state --

    async def poll(self) -> None:
        keys = list(self._held)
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
            async with self._locks[key]:
                await self._read(key)
        except Exception:
            self._answering.discard(key)
            self.entities[key].offline()
            raise

    async def _read(self, key: str) -> None:
        """Read one light and set its value. Hold its lock."""
        held = self._held[key]
        async with asyncio.timeout(DEVICE_TIMEOUT):
            await held.device.update()
        self.entities[key].set(held.light.value())
        self._answering.add(key)

    # -- operations --

    def _key(self, light: Ref[Light]) -> str:
        if light.local_id not in self._held:
            raise OperationFailed(f"{light.entity.name} is offline")
        return light.local_id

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
        key = self._key(light)
        async with self._locks[key]:
            await self._held[key].light.change(
                on=on, color=color, brightness=brightness, color_temp=color_temp, effect=effect
            )
            await self._read(key)

    @action(
        "Turn a light on if it is off, or off if it is on.", guests=True, timeout=ACTION_TIMEOUT
    )
    async def toggle(self, light: Ref[Light]) -> None:
        key = self._key(light)
        async with self._locks[key]:
            await self._held[key].light.toggle()
            await self._read(key)


def _nothing_found(refused: Sequence[Refused]) -> str:
    if refused:
        who = ", ".join(f"{r.model} at {r.host}" for r in refused)
        return f"{who} refused this login: check the username and password. {HELP}"
    return f"no Tapo lights found. {HELP}"


PLUGIN = Plugin(
    "tapo",
    "TP-Link Tapo",
    Tapo,
    types=[Light],
    guidance=(
        "Tapo lights change with tapo.set_light. A running effect overrides color and "
        "brightness; to go back to a plain light, set a color or a color_temp."
    ),
    # A broadcast, probes of the given hosts, then a login and a read of each device.
    start_timeout=60.0,
)
