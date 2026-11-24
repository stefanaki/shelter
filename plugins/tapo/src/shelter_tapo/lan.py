"""Finding the devices of one Tapo account on the LAN: broadcast, then the given hosts."""

import asyncio
import logging
import re
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass

from kasa import AuthenticationError, Credentials, Device, Discover
from shelter_core import describe_error

DISCOVERY_TIMEOUT = 15.0  # one broadcast, or one probe of a given host
DEVICE_TIMEOUT = 10.0  # one read or write
BROADCAST_SECONDS = 3
HELP = (
    "Turn on Tapo app > Me > Third-Party Services > Third-Party Compatibility, "
    "or the hub cannot talk to newer devices such as the L900 strip."
)


@dataclass(frozen=True, slots=True)
class Refused:
    """A device that refused this account's login."""

    model: str
    host: str
    mac: str
    reason: str


@dataclass(frozen=True, slots=True)
class Found:
    """What a discovery found. `devices` are logged in and read once; the caller
    disconnects them."""

    devices: Sequence[Device] = ()
    refused: Sequence[Refused] = ()


def bare_mac(mac: str) -> str:
    return mac.replace(":", "").replace("-", "").lower()


def device_name(device: Device) -> str:
    return device.alias or device.model


def device_key(model: str, mac: str) -> str:
    """A device's stable local id, kept across address changes: `l530_d9f44f`."""
    return f"{re.sub(r'[^a-z0-9]+', '_', model.lower()).strip('_')}_{bare_mac(mac)[-6:]}"


class KasaLan:
    """The LAN through python-kasa, logged in as one Tapo account."""

    def __init__(
        self, username: str, password: str, hosts: Sequence[str], log: logging.Logger
    ) -> None:
        self._credentials = Credentials(username, password)
        self._hosts = hosts
        self._log = log

    async def discover(self, skip: Collection[str] = ()) -> Found:
        """Every device that accepts this login, by broadcast and then at each of `hosts`.
        A device whose MAC is in `skip` is let go without a login."""
        opened: list[Device] = []
        try:
            async with asyncio.timeout(DISCOVERY_TIMEOUT):
                broadcast = await Discover.discover(  # pyright: ignore[reportUnknownMemberType]
                    credentials=self._credentials, discovery_timeout=BROADCAST_SECONDS
                )
            opened.extend(broadcast.values())
            await asyncio.gather(
                *(self._probe(h, opened) for h in self._hosts if h not in broadcast)
            )
            skipped = {bare_mac(mac) for mac in skip}
            await close_all((d for d in opened if bare_mac(d.mac) in skipped), self._log)
            fresh = [d for d in opened if bare_mac(d.mac) not in skipped]
            logins = await asyncio.gather(*(self._login(d) for d in fresh))
        except BaseException:
            # Also when cancelled: a device left open keeps its HTTP session.
            await close_all(opened, self._log)
            raise
        return Found(
            [d for d in logins if d is not None and not isinstance(d, Refused)],
            [r for r in logins if isinstance(r, Refused)],
        )

    async def _probe(self, host: str, opened: list[Device]) -> None:
        """Add the device at `host` to `opened` at once, so a cancelled discovery closes it."""
        try:
            async with asyncio.timeout(DISCOVERY_TIMEOUT):
                device = await Discover.discover_single(host, credentials=self._credentials)  # pyright: ignore[reportUnknownMemberType]
        except Exception as err:
            self._log.debug("no Tapo device at %s: %s", host, describe_error(err))
            return
        if device is None:  # an unsupported device
            self._log.debug("the device at %s is not a Tapo device", host)
            return
        opened.append(device)

    async def _login(self, device: Device) -> Device | Refused | None:
        """The device once it has logged in and been read; else disconnected."""
        try:
            async with asyncio.timeout(DEVICE_TIMEOUT):
                await device.update()
        except AuthenticationError as err:
            await close(device, self._log)
            return Refused(device.model, device.host, device.mac, describe_error(err))
        except Exception as err:
            self._log.debug(
                "%s at %s did not answer: %s", device.model, device.host, describe_error(err)
            )
            await close(device, self._log)
            return None
        return device


async def close_all(devices: Iterable[Device], log: logging.Logger) -> None:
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
