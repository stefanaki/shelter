import asyncio
import contextlib
import re
from collections.abc import AsyncGenerator, Callable, Iterable
from dataclasses import dataclass, replace

from pydantic import Field
from shelter_core import OperationFailed, Value

from shelter_pipewire.system import PactlSystem

# bluetoothctl colours its output, also into a pipe.
_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_EVENT = re.compile(r"\[(NEW|CHG|DEL)\] Device ([0-9A-F]{2}(?::[0-9A-F]{2}){5}) (.*)$")
_FIELD = re.compile(r"^\s*(\w+): (.*)$")
_RSSI = re.compile(r"\((-?\d+)\)\s*$|^(-?\d+)$")
# BlueZ's alias for a device that gives no name: its address, with dashes.
_UNNAMED_ALIAS = re.compile(r"^[0-9A-F]{2}(?:-[0-9A-F]{2}){5}$", re.IGNORECASE)
_DEVICE = re.compile(r"^Device ([0-9A-F]{2}(?::[0-9A-F]{2}){5})\b", re.MULTILINE)
AUDIO_ICON = "audio-"  # audio-headset, audio-headphones, audio-card (speakers)
FIND_SECONDS = 15  # to find a device again that BlueZ forgot since the scan
# bluetoothctl ends a discovery after its --timeout; this bounds a bluetoothctl that does not.
SCAN_GRACE_SECONDS = 5.0


class BluetoothDevice(Value):
    """An audio device in range or known to the machine."""

    address: str
    name: str | None = Field(description="None when the device gives none")
    paired: bool
    rssi: int | None = None  # signal strength in dBm; None when not seen in this scan


class PairedDevice(Value):
    """An audio device paired with the machine."""

    address: str
    name: str | None = Field(description="None when the device gives none")
    output: str | None = Field(description="The output it is, as an entity id; None if none")


# Gets whether the scan still runs, and each new list of devices.
type Publish = Callable[[bool, list[BluetoothDevice]], None]


@dataclass(frozen=True, slots=True)
class _Seen:
    name: str | None = None
    icon: str | None = None
    paired: bool = False
    rssi: int | None = None


def _rssi(text: str) -> int | None:
    m = _RSSI.search(text.strip())
    if m is None:
        return None
    return int(m.group(1) or m.group(2))


def _apply(seen: _Seen, key: str, value: str) -> _Seen:
    """`seen` with one `Key: value` field of `bluetoothctl info` or a `[CHG]` line."""
    match key:
        case "Name":
            return replace(seen, name=value.strip())
        case "Alias" if seen.name is None and not _UNNAMED_ALIAS.match(value.strip()):
            return replace(seen, name=value.strip())
        case "Icon":
            return replace(seen, icon=value.strip())
        case "Paired":
            return replace(seen, paired=value.strip() == "yes")
        case "RSSI":
            return replace(seen, rssi=_rssi(value))
        case _:
            return seen


def parse_info(text: str) -> _Seen:
    """`bluetoothctl info <address>`."""
    seen = _Seen()
    for line in _ANSI.sub("", text).splitlines():
        if m := _FIELD.match(line):
            seen = _apply(seen, m.group(1), m.group(2))
    return seen


def parse_devices(text: str) -> list[str]:
    """`bluetoothctl devices`: the addresses."""
    return _DEVICE.findall(_ANSI.sub("", text))


def parse_event(line: str) -> tuple[str, str, str] | None:
    """A scan's `[NEW]`, `[CHG]` or `[DEL]` line about a device: (kind, address, rest)."""
    m = _EVENT.search(_ANSI.sub("", line).strip())
    return (m.group(1), m.group(2), m.group(3)) if m else None


class Pairing:
    """Scans for audio devices and pairs them."""

    def __init__(self, system: PactlSystem, publish: Publish) -> None:
        self._system = system
        self._publish = publish
        self._lock = asyncio.Lock()
        self._scanning = False
        self._devices: list[BluetoothDevice] = []

    async def scan(self, seconds: int, skip: Iterable[str]) -> None:
        """Publish the audio devices known and found in `seconds`, leaving out `skip`."""
        if self._lock.locked():
            raise OperationFailed("a scan is already running")
        async with self._lock:
            skipped = {a.upper() for a in skip}
            seen = {a: await self._info(a) for a in await _known(self._system) if a not in skipped}
            found: set[str] = set()

            self._show(True, _audio(seen, found))
            events = _events(self._system, seconds)
            try:
                async with contextlib.aclosing(events):
                    async for kind, address, rest in events:
                        if address in skipped:
                            continue
                        if kind == "DEL":
                            seen.pop(address, None)
                        elif kind == "NEW" or address not in seen:
                            seen[address] = await self._info(address)
                        elif m := _FIELD.match(rest):
                            seen[address] = _apply(seen[address], m.group(1), m.group(2))
                        found.add(address)
                        self._show(True, _audio(seen, found))
            finally:
                self._show(False, self._devices)

    def forget(self, address: str) -> None:
        """Drop a device from the list: it is an output now, or no longer paired."""
        self._show(self._scanning, [d for d in self._devices if d.address != address])

    def _show(self, scanning: bool, devices: list[BluetoothDevice]) -> None:
        self._scanning, self._devices = scanning, devices
        self._publish(scanning, devices)

    async def pair(self, address: str) -> str | None:
        """Pair and trust the device; its name, if it gives one."""
        async with self._lock:
            try:
                seen = parse_info(await self._system.bt_info(address))
            except OperationFailed:  # BlueZ forgets an unpaired device soon after a scan
                seen = await self._find(address)
            if not seen.paired:
                await self._system.bt_pair(address)
            await self._system.bt_trust(address)
            return seen.name

    async def _find(self, address: str) -> _Seen:
        events = _events(self._system, FIND_SECONDS)
        async with contextlib.aclosing(events):
            async for _, found, _ in events:
                if found == address:
                    return await self._info(address)
        raise OperationFailed("it was not found: put it in pairing mode and try again")

    async def _info(self, address: str) -> _Seen:
        return await _info(self._system, address)


async def _events(system: PactlSystem, seconds: int) -> AsyncGenerator[tuple[str, str, str]]:
    """A discovery's events about devices, for `seconds`. Only the wait for each line is
    bounded: the caller's work between events is not the scan's."""
    async with contextlib.aclosing(system.bt_scan(seconds)) as lines:
        while True:
            try:
                async with asyncio.timeout(seconds + SCAN_GRACE_SECONDS):
                    line = await anext(lines)
            except StopAsyncIteration:
                return
            except TimeoutError:
                raise OperationFailed("the Bluetooth scan did not end") from None
            if (event := parse_event(line)) is not None:
                yield event


async def known_audio(system: PactlSystem) -> list[BluetoothDevice]:
    """The audio devices BlueZ knows now, without a scan."""
    addresses = await _known(system)
    async with asyncio.TaskGroup() as tasks:
        infos = [tasks.create_task(_info(system, a)) for a in addresses]
    return _audio({a: info.result() for a, info in zip(addresses, infos, strict=True)}, set())


async def _known(system: PactlSystem) -> list[str]:
    return parse_devices(await system.bt_devices())


async def _info(system: PactlSystem, address: str) -> _Seen:
    try:
        return parse_info(await system.bt_info(address))
    except OperationFailed:
        return _Seen()


def _audio(seen: dict[str, _Seen], found: set[str]) -> list[BluetoothDevice]:
    """The audio devices, strongest signal first; a device not found in this scan has no
    signal."""
    devices = [
        BluetoothDevice(
            address=a,
            name=s.name,
            paired=s.paired,
            rssi=s.rssi if a in found else None,
        )
        for a, s in seen.items()
        if s.icon and s.icon.startswith(AUDIO_ICON)
    ]
    return sorted(devices, key=lambda d: (d.rssi is None, -(d.rssi or 0), by_name(d.name)))


def by_name(name: str | None) -> tuple[bool, str]:
    """A sort key: by name, a device without one last."""
    return (name is None, (name or "").lower())
