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

from kasa import Device
from shelter_core import Connection, ConnectionHost, OperationFailed, describe_error

from shelter_tapo.entities import Light
from shelter_tapo.kasa_light import KasaLight
from shelter_tapo.known import KnownLight, load_known, save_known
from shelter_tapo.lan import (
    HELP,
    KasaLan,
    Refused,
    bare_mac,
    close,
    close_all,
    device_key,
    device_name,
    quiet_session_expiry,
)
from shelter_tapo.settings import TapoSettings


class Tapo(Connection[TapoSettings]):
    def __init__(self, host: ConnectionHost[TapoSettings]) -> None:
        super().__init__(host)
        self._lan = KasaLan(
            self.settings.username.get_secret_value(),
            self.settings.password.get_secret_value(),
            [str(address) for address in self.settings.hosts],
            self.log,
        )
        self._known: dict[str, KnownLight] = {}
        self._lights: dict[str, Light] = {}
        # The MACs of this account's devices that are not lights; discovery skips them.
        self._ignored: set[str] = set()

    async def start(self) -> None:
        quiet_session_expiry()
        self._known = await load_known(self.store, self.log)
        found = await self._lan.discover()
        # Known lights first, so the cards keep their order whichever light answers first.
        # A light found now takes the name it has now.
        names = {device_key(d.model, d.mac): device_name(d) for d in found.devices}
        for key, known in self._known.items():
            self._lights[key] = self.add(Light(key, names.get(key, known.name)))
        await self._adopt_all(found.devices)
        for key, light in self._lights.items():
            if light.device is None:
                self.log.warning("%s (%s) not found, keeping it offline", key, light.name)
                light.offline()
        self._log_refused(found.refused)
        if not self._known:
            raise OperationFailed(_nothing_found(found.refused))
        await save_known(self.store, self._known)
        self.every(self.settings.poll_seconds, self.poll, now=False)
        self.every(self.settings.rediscover_seconds, self.rediscover, now=False)

    async def stop(self) -> None:
        devices = [light.device.device for light in self._lights.values() if light.device]
        await close_all(devices, self.log)

    # -- finding lights --

    async def _adopt_all(self, devices: Sequence[Device]) -> None:
        # By name, so new lights get their cards in the same order whichever answers first.
        pending = sorted(devices, key=device_name)
        try:
            while pending:
                await self._adopt(pending[0])
                pending.pop(0)
        finally:
            # Cancelled partway (the connection stops): the devices not held are let go.
            held = [light.device.device for light in self._lights.values() if light.device]
            await close_all((d for d in pending if all(d is not h for h in held)), self.log)

    async def _adopt(self, device: Device) -> None:
        kasa = KasaLight.of(device)
        if kasa is None:
            self.log.info("ignoring %s at %s: not a light", device.model, device.host)
            self._ignored.add(bare_mac(device.mac))
            await close(device, self.log)
            return
        key = device_key(device.model, device.mac)
        light = self._lights.get(key)
        retired = None
        if light is not None and light.name != kasa.name:
            # An entity's name is fixed: a light renamed in the Tapo app comes back as a new
            # entity of the same id.
            retired = await light.retire()
            self.remove(key)
            light = None
        if light is None:
            light = self._lights[key] = self.add(Light(key, kasa.name))
        replaced = await light.adopt(kasa) or retired
        self._known[key] = KnownLight(mac=device.mac, name=kasa.name, model=device.model)
        self.log.info("light %s: %s at %s", key, kasa.name, device.host)
        if replaced is not None:
            await close(replaced.device, self.log)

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
        answering = [
            light.device.device.mac
            for light in self._lights.values()
            if light.device and light.answering
        ]
        found = await self._lan.discover(skip=[*answering, *self._ignored])
        await self._adopt_all(found.devices)
        self._log_refused(found.refused)
        if self._known != before:
            await save_known(self.store, self._known)
        if missing := sorted(key for key, light in self._lights.items() if not light.answering):
            raise OperationFailed(f"not reachable: {', '.join(missing)}")

    # -- state --

    async def poll(self) -> None:
        held = {key: light for key, light in self._lights.items() if light.device}
        # Gathered, not in a task group: one silent light must not cancel the others' reads.
        results = await asyncio.gather(
            *(light.refresh() for light in held.values()), return_exceptions=True
        )
        failed = [
            f"{key}: {describe_error(result)}"
            for key, result in zip(held, results, strict=True)
            if isinstance(result, BaseException)
        ]
        if failed:
            raise OperationFailed("; ".join(failed))


def _nothing_found(refused: Sequence[Refused]) -> str:
    if refused:
        who = ", ".join(f"{r.model} at {r.host}" for r in refused)
        return f"{who} refused this login: check the username and password. {HELP}"
    return f"no Tapo lights found. {HELP}"
