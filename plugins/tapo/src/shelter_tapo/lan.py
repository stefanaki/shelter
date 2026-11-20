"""Finding lights on the LAN: broadcast discovery plus the hosts given in the settings."""

import asyncio
import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from kasa import AuthenticationError, Credentials, Device, Discover, Module
from shelter_core import describe_error

from shelter_tapo.device import KasaLight, LightDevice

DISCOVERY_TIMEOUT = 15.0  # one broadcast, or one probe of a given host
DEVICE_TIMEOUT = 10.0  # one read or write to one light
BROADCAST_SECONDS = 3


@dataclass(frozen=True, slots=True)
class Found:
    """What a discovery found. `refused`: host -> why, for devices that refused the login."""

    lights: Sequence[LightDevice] = ()
    refused: Mapping[str, str] = field(default_factory=dict[str, str])


class KasaLan:
    """The LAN through python-kasa, logged in as one Tapo account."""

    def __init__(
        self, username: str, password: str, hosts: Sequence[str], log: logging.Logger
    ) -> None:
        self._credentials = Credentials(username, password)
        self._hosts = hosts
        self._log = log

    async def discover(self) -> Found:
        """Every light that answers with this account. The caller closes them."""
        async with asyncio.timeout(DISCOVERY_TIMEOUT):
            found: dict[str, Device] = dict(
                await Discover.discover(  # pyright: ignore[reportUnknownMemberType]
                    credentials=self._credentials, discovery_timeout=BROADCAST_SECONDS
                )
            )
        hosts = [h for h in self._hosts if h not in found]
        probed = await asyncio.gather(*(self._probe(h) for h in hosts))
        found |= {h: d for h, d in zip(hosts, probed, strict=True) if d is not None}
        refused: dict[str, str] = {}
        lights = await asyncio.gather(*(self._light(h, d, refused) for h, d in found.items()))
        return Found([light for light in lights if light is not None], refused)

    async def _probe(self, host: str) -> Device | None:
        try:
            async with asyncio.timeout(DISCOVERY_TIMEOUT):
                return await Discover.discover_single(host, credentials=self._credentials)  # pyright: ignore[reportUnknownMemberType]
        except Exception as err:
            self._log.warning("no Tapo device at %s: %s", host, describe_error(err))
            return None

    async def _light(self, host: str, device: Device, refused: dict[str, str]) -> KasaLight | None:
        """The device as a light, once it answers; None (and disconnected) otherwise."""
        try:
            async with asyncio.timeout(DEVICE_TIMEOUT):
                await device.update()
        except AuthenticationError as err:
            refused[host] = describe_error(err)
            await self._disconnect(device)
            return None
        except Exception as err:
            self._log.warning("Tapo device at %s did not answer: %s", host, describe_error(err))
            await self._disconnect(device)
            return None
        if Module.Light not in device.modules:
            self._log.info("ignoring %s at %s: not a light", device.model, host)
            await self._disconnect(device)
            return None
        return KasaLight(device)

    async def _disconnect(self, device: Device) -> None:
        try:
            async with asyncio.timeout(DEVICE_TIMEOUT):
                await device.disconnect()
        except Exception as err:
            self._log.debug("disconnecting %s: %s", device.host, describe_error(err))
