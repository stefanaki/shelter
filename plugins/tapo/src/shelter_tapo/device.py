"""What a light and a plug share: the device that reaches them, and one request at a time."""

import asyncio
from abc import abstractmethod
from typing import Protocol

from kasa import Device
from shelter_core import Entity, OperationFailed, State


class Reached(Protocol):
    """A device as python-kasa reaches it. What it reads is the device's as of the last
    `update()`."""

    @property
    def device(self) -> Device: ...

    @property
    def name(self) -> str: ...

    async def update(self) -> None: ...


class TapoDevice[S: State, R: Reached](Entity[S], helper=True):
    """A device this connection has seen. It reaches the device once discovery finds it, and
    again through a new one when the device moves to a new address."""

    def __init__(self, local_id: str, name: str, *, guests: bool) -> None:
        super().__init__(local_id, name=name, guests=guests)
        self._device: R | None = None
        # One request at a time per device, and none on a device being replaced.
        self._lock = asyncio.Lock()

    @property
    def device(self) -> R | None:
        return self._device

    @property
    def answering(self) -> bool:
        """Its device answered its last read."""
        return self._device is not None and self.status == "live"

    async def adopt(self, device: R) -> R | None:
        """Reach it through `device` from now on, which has just been read. Returns the
        device it replaces."""
        async with self._lock:
            replaced, self._device = self._device, device
            self.state = self._state_of(device)
        return replaced

    async def retire(self) -> R | None:
        """Let go of its device, after the call in flight on it. Returns that device."""
        async with self._lock:
            replaced, self._device = self._device, None
        return replaced

    async def refresh(self) -> None:
        """Read the device; it is offline while that fails."""
        try:
            async with self._lock:
                await self._reread(self._reachable())
        except Exception:
            self.offline()
            raise

    @abstractmethod
    def _state_of(self, device: R) -> S:
        """Its state as of the device's last read."""

    async def _reread(self, device: R) -> None:
        await device.update()
        self.state = self._state_of(device)

    def _reachable(self) -> R:
        """Hold its lock: the device may be replaced until then."""
        if self._device is None:
            raise OperationFailed(f"{self.name} is offline")
        return self._device
