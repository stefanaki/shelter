import contextlib
import json
import re
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from dataclasses import dataclass
from typing import Any, cast

from shelter_core import OperationFailed

from shelter_pipewire.commands import COMMAND_TIMEOUT, Commands

CONNECT_TIMEOUT = 20.0  # bluetoothctl connect and disconnect
PAIR_TIMEOUT = 40.0
BT_CONNECTED = re.compile(r"^\s*Connected:\s*yes\s*$", re.MULTILINE)
BT_PAIRED = re.compile(r"^\s*Paired:\s*yes\s*$", re.MULTILINE)
# An address, and the word "device" before it, as bluetoothctl puts it: "the device" stands.
MAC = re.compile(r"(?:\b[Dd]evice\s+)?\b[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}\b")
# `pactl subscribe` lines worth a refresh, e.g. "Event 'change' on sink #56".
CHANGES = (" sink ", " server ", " sink-input ", " card ")
# `pactl list modules short`: "<index>\tmodule-null-sink\tsink_name=<name> …".
NULL_SINK_MODULE = re.compile(r"^(\d+)\tmodule-null-sink\t.*\bsink_name=(\S+)", re.MULTILINE)


@dataclass(frozen=True, slots=True)
class Sink:
    name: str  # stable PipeWire node name, e.g. alsa_output.usb-…Speaker__sink
    description: str
    volume: int  # 0-100, the loudest channel
    muted: bool
    bluetooth: str | None = None  # device address, for Bluetooth sinks


def pick(
    sinks: Sequence[Sink], *, name: str | None = None, address: str | None = None
) -> Sink | None:
    for s in sinks:
        if (name and s.name == name) or (address and s.bluetooth == address.upper()):
            return s
    return None


def parse_sinks(text: str) -> list[Sink]:
    """`pactl -f json list sinks`."""
    out: list[Sink] = []
    for raw in _json_list(text):
        props = cast(dict[str, Any], raw.get("properties") or {})
        address = props.get("api.bluez5.address")
        out.append(
            Sink(
                name=str(raw.get("name", "")),
                description=str(raw.get("description", "")),
                volume=_volume(raw),
                muted=bool(raw.get("mute", False)),
                bluetooth=str(address).upper() if address else None,
            )
        )
    return out


def _volume(sink: dict[str, Any]) -> int:
    channels = cast(dict[str, dict[str, Any]], sink.get("volume") or {})
    percents = [int(str(c.get("value_percent", "0")).rstrip("%") or 0) for c in channels.values()]
    return max(0, min(100, max(percents, default=0)))


def _last_line(text: str) -> str | None:
    lines = [line for line in text.strip().splitlines() if line.strip()]
    return lines[-1] if lines else None


def _json_list(text: str) -> list[dict[str, Any]]:
    try:
        value = json.loads(text or "[]")
    except json.JSONDecodeError as err:
        raise OperationFailed(f"pactl gave output that does not read: {err}") from None
    if not isinstance(value, list):
        raise OperationFailed("pactl gave output that does not read: not a list")
    return [cast(dict[str, Any], v) for v in cast(list[Any], value) if isinstance(v, dict)]


class PactlSystem:
    """The local machine, through pactl and bluetoothctl."""

    def __init__(self, commands: Commands) -> None:
        self._commands = commands

    async def _run(self, *argv: str, limit: float = COMMAND_TIMEOUT) -> str:
        return await self._commands.run(argv, limit)

    async def sinks(self) -> list[Sink]:
        return parse_sinks(await self._run("pactl", "-f", "json", "list", "sinks"))

    async def default_sink(self) -> str | None:
        return (await self._run("pactl", "get-default-sink")).strip() or None

    async def set_default(self, sink: str) -> None:
        await self._run("pactl", "set-default-sink", sink)

    async def move_streams(self, sink: str) -> None:
        """Move every playing stream to this sink."""
        streams = _json_list(await self._run("pactl", "-f", "json", "list", "sink-inputs"))
        for index in (s["index"] for s in streams if "index" in s):
            with contextlib.suppress(OperationFailed):  # a stream may end meanwhile
                await self._run("pactl", "move-sink-input", str(index), sink)

    async def null_sinks(self) -> dict[str, str]:
        """Every null sink by name, with the index of the module that made it."""
        out = await self._run("pactl", "list", "modules", "short")
        return {name: index for index, name in NULL_SINK_MODULE.findall(out)}

    async def load_null_sink(self, name: str, description: str) -> None:
        """A sink that plays nowhere; what plays to it comes out of `<name>.monitor`."""
        # pactl joins its arguments with spaces: the outer quotes keep the description whole.
        plain = description.replace('"', "").replace("'", "")
        properties = f"sink_properties='device.description=\"{plain}\"'"
        await self._run("pactl", "load-module", "module-null-sink", f"sink_name={name}", properties)

    async def unload_module(self, index: str) -> None:
        await self._run("pactl", "unload-module", index)

    async def set_volume(self, sink: str, level: int | None, muted: bool | None) -> None:
        if level is not None:
            await self._run("pactl", "set-sink-volume", sink, f"{level}%")
        if muted is not None:
            await self._run("pactl", "set-sink-mute", sink, "1" if muted else "0")

    async def bt_connected(self, address: str) -> bool:
        return bool(BT_CONNECTED.search(await self._run("bluetoothctl", "info", address)))

    async def bt_connect(self, address: str) -> None:
        out = await self._run("bluetoothctl", "connect", address, limit=CONNECT_TIMEOUT)
        if "Connection successful" not in out and not await self.bt_connected(address):
            raise OperationFailed(_last_line(out) or "no answer from the device")

    async def bt_disconnect(self, address: str) -> None:
        await self._run("bluetoothctl", "disconnect", address, limit=CONNECT_TIMEOUT)

    async def bt_devices(self) -> str:
        return await self._run("bluetoothctl", "devices")

    async def bt_info(self, address: str) -> str:
        return await self._run("bluetoothctl", "info", address)

    def bt_scan(self, seconds: int) -> AsyncGenerator[str]:
        """Discovery's output, line by line, for `seconds`. BlueZ ends the discovery when
        bluetoothctl exits, also when it is killed."""
        return self._commands.follow(("bluetoothctl", "--timeout", str(seconds), "scan", "on"))

    async def bt_pair(self, address: str) -> None:
        # The agent answers the device's questions: no PIN, as for a headset.
        out = await self._run(
            "bluetoothctl", "--agent", "NoInputNoOutput", "pair", address, limit=PAIR_TIMEOUT
        )
        if "Pairing successful" not in out and not BT_PAIRED.search(
            await self._run("bluetoothctl", "info", address)
        ):
            raise OperationFailed(_last_line(out) or "the device did not pair")

    async def bt_remove(self, address: str) -> None:
        # bluetoothctl fails also for a device BlueZ no longer knows, which is removed all
        # the same; only one still paired is not.
        try:
            await self._run("bluetoothctl", "remove", address)
        except OperationFailed as err:
            # The person knows the device by its name, not its address.
            refused = OperationFailed(MAC.sub("the device", str(err)))
            try:
                info = await self._run("bluetoothctl", "info", address)
            except OperationFailed:
                # info fails too while bluetoothd hangs or the controller is gone: the
                # device is unknown only when BlueZ's list, which always answers, lacks it.
                listed = await self._listed()
                if listed is None or address.upper() in listed:
                    raise refused from None
                return
            if BT_PAIRED.search(info):
                raise refused from None

    async def _listed(self) -> str | None:
        """BlueZ's devices, in upper case; None when bluetoothctl does not answer."""
        try:
            return (await self._run("bluetoothctl", "devices")).upper()
        except OperationFailed:
            return None

    async def bt_trust(self, address: str) -> None:
        await self._run("bluetoothctl", "trust", address)

    async def bt_music_profile(self, address: str) -> None:
        """Put a connected Bluetooth device in its music profile (A2DP). WirePlumber restores
        a device's last profile, which for a headset may be the call profile (mono)."""
        cards = _json_list(await self._run("pactl", "-f", "json", "list", "cards"))
        card_name = f"bluez_card.{address.upper().replace(':', '_')}"
        card = next(
            (
                c
                for c in cards
                if str(
                    cast(dict[str, Any], c.get("properties") or {}).get("api.bluez5.address", "")
                ).upper()
                == address.upper()
                or c.get("name") == card_name
            ),
            None,
        )
        if card is None:
            raise OperationFailed("its Bluetooth sound card is not there")
        profiles = cast(dict[str, dict[str, Any]], card.get("profiles") or {})
        music = [
            n for n, p in profiles.items() if n.startswith("a2dp-sink") and p.get("available", True)
        ]
        if not music:
            raise OperationFailed("it offers no music (A2DP) profile")
        best = "a2dp-sink" if "a2dp-sink" in music else music[0]  # plain a2dp-sink: best codec
        if card.get("active_profile") != best:
            await self._run("pactl", "set-card-profile", str(card["name"]), best)

    async def changes(self) -> AsyncIterator[None]:
        """Yields whenever sinks, the default or streams may have changed. Raises
        `OperationFailed` when `pactl subscribe` ends (PipeWire restarted)."""
        async for line in self._commands.follow(("pactl", "subscribe")):
            if any(k in line for k in CHANGES):
                yield None
        raise OperationFailed("pactl subscribe ended")
