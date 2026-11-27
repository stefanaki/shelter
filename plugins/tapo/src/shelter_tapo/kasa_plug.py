"""A Tapo plug through python-kasa: its switch, its energy meter and its settings."""

import asyncio
import calendar
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal

from kasa import Device, DeviceType, Module
from kasa.smart.modules import Firmware
from pydantic import BaseModel, JsonValue, TypeAdapter, ValidationError
from shelter_core import InvalidArguments, OperationFailed, Range

from shelter_tapo.lan import DEVICE_TIMEOUT, device_name

# python-kasa reports no bound for auto-off; ours is a day.
AUTO_OFF_MINUTES = Range(min=1, max=1440)

type AfterPowerCut = Literal["on", "off", "last"]
# The plug's history: mean power every 5 minutes or every hour; energy per day or per month.
type PowerStep = Literal[5, 60]
type EnergyStep = Literal[1440, 43200]
POWER_POINTS = 144


class _History(BaseModel):
    data: list[int]


_ANSWER = TypeAdapter(dict[str, _History])


class _DefaultStates(BaseModel):
    """Tapo's `default_states`: `last_states`, or `custom` with the `state` to take."""

    type: str
    state: dict[str, JsonValue] = {}


@dataclass(frozen=True, slots=True)
class PlugReading:
    """A plug as of its last read. None: the plug has no such feature."""

    on: bool
    on_since: float | None
    power: float | None
    voltage: float | None
    current: float | None
    energy_today: float | None
    energy_month: float | None
    overloaded: bool
    led: bool | None
    auto_off: bool | None
    auto_off_minutes: int | None
    auto_off_at: float | None
    # Watts; 0 is off.
    protection: int | None
    protection_range: Range | None
    auto_update: bool | None
    after_power_cut: AfterPowerCut | None
    model: str
    firmware: str | None
    latest_firmware: str | None
    update_available: bool | None
    signal_level: int | None
    rssi: int | None
    cloud: bool | None


class KasaPlug:
    """A plug's device as python-kasa reaches it. What it reads is the device's as of the
    last `update()`."""

    def __init__(self, device: Device) -> None:
        self._dev = device

    @classmethod
    def of(cls, device: Device) -> "KasaPlug | None":
        """The device as a plug, if it is one. The device has been updated."""
        return cls(device) if device.device_type is DeviceType.Plug else None

    @property
    def device(self) -> Device:
        return self._dev

    @property
    def name(self) -> str:
        return device_name(self._dev)

    async def update(self) -> None:
        async with asyncio.timeout(DEVICE_TIMEOUT):
            await self._dev.update()

    def reading(self) -> PlugReading:
        dev = self._dev
        modules = dev.modules
        energy = modules.get(Module.Energy)
        led = modules.get(Module.Led)
        auto_off = modules.get(Module.AutoOff)
        protection = modules.get(Module.PowerProtection)
        firmware = modules.get(Module.Firmware)
        cloud = modules.get(Module.Cloud)
        return PlugReading(
            on=dev.is_on,
            on_since=_epoch(dev.on_since) if dev.is_on else None,
            power=energy.current_consumption if energy else None,
            voltage=energy.voltage if energy else None,
            current=energy.current if energy else None,
            energy_today=energy.consumption_today if energy else None,
            energy_month=energy.consumption_this_month if energy else None,
            overloaded=protection.overloaded if protection else False,
            led=led.led if led else None,
            auto_off=auto_off.enabled if auto_off else None,
            auto_off_minutes=auto_off.delay if auto_off else None,
            auto_off_at=_epoch(auto_off.auto_off_at) if auto_off else None,
            protection=(protection.protection_threshold if protection.enabled else 0)
            if protection
            else None,
            protection_range=self._protection_range,
            auto_update=firmware.auto_update_enabled if firmware else None,
            after_power_cut=self._after_power_cut,
            model=dev.model,
            firmware=firmware.current_firmware if firmware else None,
            latest_firmware=firmware.latest_firmware if firmware else None,
            update_available=firmware.update_available if firmware else None,
            signal_level=_int_or_none(dev.sys_info.get("signal_level")),
            rssi=dev.rssi,
            cloud=cloud.is_connected if cloud else None,
        )

    @property
    def _protection_range(self) -> Range | None:
        threshold = self._dev.features.get("power_protection_threshold")
        if threshold is None:
            return None
        return Range(min=threshold.minimum_value, max=threshold.maximum_value)

    @property
    def _after_power_cut(self) -> AfterPowerCut | None:
        """What the plug does when power comes back: Tapo's `default_states`."""
        try:
            default = _DefaultStates.model_validate(self._dev.sys_info.get("default_states"))
        except ValidationError:
            return None
        if default.type == "last_states":
            return "last"
        if default.type == "custom":
            return "on" if default.state.get("on") is True else "off"
        return None

    async def switch(self, on: bool) -> None:
        if on:
            await self._dev.turn_on()  # pyright: ignore[reportUnknownMemberType]
        else:
            await self._dev.turn_off()  # pyright: ignore[reportUnknownMemberType]

    async def set_led(self, on: bool) -> None:
        led = self._dev.modules.get(Module.Led)
        if led is None:
            raise InvalidArguments(f"{self.name} has no LED")
        await led.set_led(on)  # pyright: ignore[reportUnknownMemberType]

    async def set_auto_off(self, enabled: bool | None, minutes: int | None) -> None:
        """The minutes first, so a timer turned on runs for the new ones."""
        auto_off = self._dev.modules.get(Module.AutoOff)
        if auto_off is None:
            raise InvalidArguments(f"{self.name} has no auto-off")
        if minutes is not None:
            await auto_off.set_delay(minutes)  # pyright: ignore[reportUnknownMemberType]
        if enabled is not None:
            await auto_off.set_enabled(enabled)  # pyright: ignore[reportUnknownMemberType]

    async def set_protection(self, watts: int) -> None:
        """0 turns overload protection off."""
        protection = self._dev.modules.get(Module.PowerProtection)
        if protection is None:
            raise InvalidArguments(f"{self.name} has no overload protection")
        if watts == 0:
            await protection.set_enabled(False)  # pyright: ignore[reportUnknownMemberType]
        else:
            await protection.set_enabled(True, threshold=watts)  # pyright: ignore[reportUnknownMemberType]

    async def set_auto_update(self, enabled: bool) -> None:
        await self._firmware().set_auto_update_enabled(enabled)

    async def check_firmware(self) -> None:
        # python-kasa logs a failed check and returns None.
        if await self._firmware().check_latest_firmware() is None:
            raise OperationFailed(f"{self.name} could not reach TP-Link's update service")

    async def update_firmware(self) -> None:
        """Download and install the newer firmware the last check found. The plug restarts."""
        firmware = self._firmware()
        if not firmware.update_available:
            raise InvalidArguments(f"{self.name} has no newer firmware: check for one first")
        await firmware.update()  # pyright: ignore[reportUnknownMemberType]

    async def reboot(self) -> None:
        await self._dev.reboot()

    @property
    def clock(self) -> datetime:
        """The plug's time and zone, as of the last update."""
        return self._dev.time

    async def power_data(self, start: int, end: int, minutes: PowerStep) -> list[int]:
        """The mean watts of each `minutes` from `start` to `end` (epoch seconds); -1 where
        the plug has none. At most POWER_POINTS per request."""
        params = {"start_timestamp": start, "end_timestamp": end, "interval": minutes}
        return await self._history("get_power_data", params)

    async def energy_data(self, first: date, minutes: EnergyStep) -> list[int]:
        """Wh per day of the quarter that starts on `first`, or per month of its year."""
        # The plug reads these timestamps as its own wall clock written as UTC.
        at = calendar.timegm(first.timetuple())
        params = {"start_timestamp": at, "end_timestamp": at, "interval": minutes}
        return await self._history("get_energy_data", params)

    async def _history(self, method: str, params: dict[str, int]) -> list[int]:
        async with asyncio.timeout(DEVICE_TIMEOUT):
            answer: object = await self._dev.protocol.query({method: params})  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        try:
            return _ANSWER.validate_python(answer)[method].data
        except (ValidationError, KeyError) as err:
            raise OperationFailed(f"{self.name} sent an unreadable {method}: {err}") from err

    def _firmware(self) -> Firmware:
        firmware = self._dev.modules.get(Module.Firmware)
        if firmware is None:
            raise InvalidArguments(f"{self.name} has no firmware updates")
        return firmware


def _epoch(at: datetime | None) -> float | None:
    return at.timestamp() if at else None


def _int_or_none(value: object) -> int | None:
    return value if isinstance(value, int) else None
