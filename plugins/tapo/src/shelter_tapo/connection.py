"""TP-Link Tapo devices over the LAN (python-kasa, KLAP). One connection is one Tapo account.

The connection finds every device that accepts its login, by broadcast and then at the
`hosts` in its settings. Each light and each plug is an entity. The store keeps every
device seen, so a device that is missing keeps its entity, offline, and the `rediscover`
job adopts it when it answers again, also at a new address after a DHCP change.

State comes from polling. The L900 strip drops its session after a few idle seconds, so the
first request after a pause takes about 1 s while python-kasa logs in again; the UI hides
the delay optimistically. Each minute the plugs' power and energy go to their history.
"""

import asyncio
import time
from collections.abc import Sequence
from datetime import tzinfo
from typing import ClassVar

from kasa import Device
from shelter_core import Connection, ConnectionHost, OperationFailed, describe_error

from shelter_tapo.history import EnergyHistory
from shelter_tapo.kasa_light import KasaLight
from shelter_tapo.kasa_plug import KasaPlug
from shelter_tapo.known import Kind, KnownDevice, load_known, save_known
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
from shelter_tapo.light import Light
from shelter_tapo.plug import Plug
from shelter_tapo.settings import TapoSettings

RECORD_SECONDS = 60
PRUNE_SECONDS = 3600


class Tapo(Connection[TapoSettings]):
    # The zone of the history's days; None is the system's.
    tz: ClassVar[tzinfo | None] = None

    def __init__(self, host: ConnectionHost[TapoSettings]) -> None:
        super().__init__(host)
        self._lan = KasaLan(
            self.settings.username.get_secret_value(),
            self.settings.password.get_secret_value(),
            [str(address) for address in self.settings.hosts],
            self.log,
        )
        self._switchable = {bare_mac(mac) for mac in self.settings.switchable}
        self._history = EnergyHistory(self.store, self.tz)
        self._known: dict[str, KnownDevice] = {}
        self._devices: dict[str, Light | Plug] = {}
        # The MACs of this account's devices that are neither lights nor plugs; discovery
        # skips them.
        self._ignored: set[str] = set()

    def now(self) -> float:
        return time.time()

    async def start(self) -> None:
        quiet_session_expiry()
        self._known = await load_known(self.store, self.log)
        found = await self._lan.discover()
        # Known devices first, so the cards keep their order whichever answers first. A
        # device found now takes the name it has now.
        names = {device_key(d.model, d.mac): device_name(d) for d in found.devices}
        for key, known in self._known.items():
            name = names.get(key, known.name)
            self._devices[key] = self.add(self._entity(key, name, known.kind, known.mac))
        await self._adopt_all(found.devices)
        for key, entity in self._devices.items():
            if entity.device is None:
                self.log.warning("%s (%s) not found, keeping it offline", key, entity.name)
                entity.offline()
        self._log_refused(found.refused)
        if not self._known:
            raise OperationFailed(_nothing_found(found.refused))
        await save_known(self.store, self._known)
        self.every(self.settings.poll_seconds, self.poll, now=False)
        self.every(self.settings.rediscover_seconds, self.rediscover, now=False)
        self.every(RECORD_SECONDS, self.record_energy, now=False)
        self.every(PRUNE_SECONDS, self.prune_energy, now=False)

    async def stop(self) -> None:
        devices = [entity.device.device for entity in self._devices.values() if entity.device]
        await close_all(devices, self.log)

    # -- finding devices --

    def _entity(self, key: str, name: str, kind: Kind, mac: str) -> Light | Plug:
        if kind == "light":
            return Light(key, name)
        return Plug(
            key,
            name,
            kept_on=bare_mac(mac) not in self._switchable,
            history=self._history,
            now=self.now,
        )

    async def _adopt_all(self, devices: Sequence[Device]) -> None:
        # By name, so new devices get their cards in the same order whichever answers first.
        pending = sorted(devices, key=device_name)
        try:
            while pending:
                await self._adopt(pending[0])
                pending.pop(0)
        finally:
            # Cancelled partway (the connection stops): the devices not held are let go.
            held = [entity.device.device for entity in self._devices.values() if entity.device]
            await close_all((d for d in pending if all(d is not h for h in held)), self.log)

    async def _adopt(self, device: Device) -> None:
        reached = KasaLight.of(device) or KasaPlug.of(device)
        if reached is None:
            self.log.info(
                "ignoring %s at %s: neither a light nor a plug", device.model, device.host
            )
            self._ignored.add(bare_mac(device.mac))
            await close(device, self.log)
            return
        kind: Kind = "light" if isinstance(reached, KasaLight) else "plug"
        key = device_key(device.model, device.mac)
        entity = self._devices.get(key)
        retired = None
        if entity is not None and entity.name != reached.name:
            # An entity's name is fixed: a device renamed in the Tapo app comes back as a
            # new entity of the same id.
            retired = await entity.retire()
            self.remove(key)
            entity = None
        if entity is None:
            entity = self._devices[key] = self.add(
                self._entity(key, reached.name, kind, device.mac)
            )
        match entity, reached:
            case Light(), KasaLight():
                replaced = await entity.adopt(reached) or retired
            case Plug(), KasaPlug():
                replaced = await entity.adopt(reached) or retired
            case _:
                raise OperationFailed(f"{key} was known as a {entity.type_id}, now a {kind}")
        self._known[key] = KnownDevice(
            mac=device.mac, name=reached.name, model=device.model, kind=kind
        )
        self.log.info("%s %s: %s at %s", kind, key, reached.name, device.host)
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
        """Look again for devices that are missing or stopped answering, and for new ones."""
        before = dict(self._known)
        answering = [
            entity.device.device.mac
            for entity in self._devices.values()
            if entity.device and entity.answering
        ]
        found = await self._lan.discover(skip=[*answering, *self._ignored])
        await self._adopt_all(found.devices)
        self._log_refused(found.refused)
        if self._known != before:
            await save_known(self.store, self._known)
        if missing := sorted(key for key, entity in self._devices.items() if not entity.answering):
            raise OperationFailed(f"not reachable: {', '.join(missing)}")

    # -- state --

    async def poll(self) -> None:
        held = {key: entity for key, entity in self._devices.items() if entity.device}
        # Gathered, not in a task group: one silent device must not cancel the others' reads.
        results = await asyncio.gather(
            *(entity.refresh() for entity in held.values()), return_exceptions=True
        )
        failed = [
            f"{key}: {describe_error(result)}"
            for key, result in zip(held, results, strict=True)
            if isinstance(result, BaseException)
        ]
        if failed:
            raise OperationFailed("; ".join(failed))

    # -- the plugs' history --

    async def record_energy(self) -> None:
        """The power and today's energy of each plug that answered its last read."""
        at = self.now()
        for plug in self._plugs():
            if plug.answering:
                state = plug.state
                await self._history.record(plug.local_id, at, state.power, state.energy_today)

    async def prune_energy(self) -> None:
        await self._history.prune(self.now())

    def _plugs(self) -> list[Plug]:
        return [entity for entity in self._devices.values() if isinstance(entity, Plug)]


def _nothing_found(refused: Sequence[Refused]) -> str:
    if refused:
        who = ", ".join(f"{r.model} at {r.host}" for r in refused)
        return f"{who} refused this login: check the username and password. {HELP}"
    return f"no Tapo lights or plugs found. {HELP}"
