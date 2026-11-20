"""Finding a Tapo device on the LAN by its MAC: broadcast discovery, then the given host."""

import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass

from kasa import AuthenticationError, Credentials, Device, Discover
from shelter_core import OperationFailed, describe_error

DISCOVERY_TIMEOUT = 15.0  # one broadcast, or one probe of the given host
DEVICE_TIMEOUT = 10.0  # one read or write
BROADCAST_SECONDS = 3
# The settings form waits 3 s for its suggestions.
SCAN_SECONDS = 2
HELP = (
    "Turn on Tapo app > Me > Third-Party Services > Third-Party Compatibility, "
    "or the hub cannot talk to newer devices such as the L900 strip."
)


@dataclass(frozen=True, slots=True)
class Seen:
    """A device that answered a broadcast, before any login."""

    model: str
    host: str
    mac: str


def same_mac(a: str, b: str) -> bool:
    return _bare(a) == _bare(b)


def _bare(mac: str) -> str:
    return mac.replace(":", "").replace("-", "").lower()


async def scan(log: logging.Logger) -> list[Seen]:
    """Every Tapo device that answers a broadcast. Needs no account."""
    async with asyncio.timeout(SCAN_SECONDS + 1):
        found = await Discover.discover(discovery_timeout=SCAN_SECONDS)  # pyright: ignore[reportUnknownMemberType]
    seen = [Seen(d.model, d.host, d.mac) for d in found.values()]
    await _close_all(found.values(), log)
    return sorted(seen, key=lambda s: s.host)


class KasaLan:
    """The LAN through python-kasa, logged in as one Tapo account."""

    def __init__(self, username: str, password: str, log: logging.Logger) -> None:
        self._credentials = Credentials(username, password)
        self._log = log

    async def find(self, mac: str, host: str | None) -> Device:
        """The device with this MAC, logged in and read once. The caller disconnects it.

        Raises `OperationFailed` when no device has the MAC, or it refuses the login or does
        not answer."""
        device = await self._broadcast(mac)
        if device is None and host is not None:
            device = await self._probe(host, mac)
        if device is None:
            where = f" or at {host}" if host else ""
            raise OperationFailed(f"no Tapo device with MAC {mac} answered the broadcast{where}")
        try:
            async with asyncio.timeout(DEVICE_TIMEOUT):
                await device.update()
        except BaseException as err:
            # Also when cancelled: a device left open keeps its HTTP session.
            await close(device, self._log)
            if isinstance(err, AuthenticationError):
                raise OperationFailed(
                    f"{device.model} at {device.host} refused this login "
                    f"({describe_error(err)}): check the username and password. {HELP}"
                ) from err
            if isinstance(err, Exception):
                raise OperationFailed(
                    f"{device.model} at {device.host} did not answer: {describe_error(err)}"
                ) from err
            raise
        return device

    async def _broadcast(self, mac: str) -> Device | None:
        async with asyncio.timeout(DISCOVERY_TIMEOUT):
            found = await Discover.discover(  # pyright: ignore[reportUnknownMemberType]
                credentials=self._credentials, discovery_timeout=BROADCAST_SECONDS
            )
        match = next((d for d in found.values() if same_mac(d.mac, mac)), None)
        try:
            await _close_all((d for d in found.values() if d is not match), self._log)
        except BaseException:
            if match is not None:
                await close(match, self._log)
            raise
        return match

    async def _probe(self, host: str, mac: str) -> Device | None:
        try:
            async with asyncio.timeout(DISCOVERY_TIMEOUT):
                device = await Discover.discover_single(host, credentials=self._credentials)  # pyright: ignore[reportUnknownMemberType]
        except Exception as err:
            self._log.debug("no Tapo device at %s: %s", host, describe_error(err))
            return None
        if device is None:  # an unsupported device
            self._log.debug("the device at %s is not a Tapo device", host)
            return None
        if same_mac(device.mac, mac):
            return device
        self._log.debug("the device at %s is %s %s, not %s", host, device.model, device.mac, mac)
        await close(device, self._log)
        return None


async def _close_all(devices: Iterable[Device], log: logging.Logger) -> None:
    await asyncio.gather(*(close(d, log) for d in devices))


async def close(device: Device, log: logging.Logger) -> None:
    """Disconnect the device, also when the caller is cancelled meanwhile."""
    await asyncio.shield(_disconnect(device, log))


async def _disconnect(device: Device, log: logging.Logger) -> None:
    try:
        async with asyncio.timeout(DEVICE_TIMEOUT):
            await device.disconnect()
    except Exception as err:
        log.debug("disconnecting %s: %s", device.host, describe_error(err))


class _QuietSessionExpiry(logging.Filter):
    """The L900 drops its session after a few idle seconds. python-kasa then logs the 403
    as an error and logs in again by itself. That is routine, so log it at debug level."""

    def filter(self, record: logging.LogRecord) -> bool:
        if "Response status is 403" in record.getMessage():
            record.levelno, record.levelname = logging.DEBUG, "DEBUG"
            return logging.getLogger(record.name).isEnabledFor(logging.DEBUG)
        return True


_QUIET = _QuietSessionExpiry()


def quiet_session_expiry() -> None:
    logger = logging.getLogger("kasa.transports.klaptransport")
    if _QUIET not in logger.filters:
        logger.addFilter(_QUIET)
