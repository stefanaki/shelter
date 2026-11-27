"""The plug entity, `tapo.plug`: its switch, its energy meter, its settings, and the history
the plug keeps.

A plug is kept on unless the connection's settings list it as one that may switch off. A
plug kept on refuses every change that can cut its power: off, auto-off, overload
protection, firmware updates and a restart. A plug may run a home's machines.
"""

from typing import Annotated

from pydantic import Field
from shelter_core import (
    Call,
    PermissionDenied,
    Range,
    SeriesData,
    State,
    Timestamp,
    Value,
    Within,
    action,
    query,
)

from shelter_tapo.device import TapoDevice
from shelter_tapo.history import EnergyRange, PowerRange, energy_series, power_series
from shelter_tapo.kasa_plug import AUTO_OFF_MINUTES, AfterPowerCut, KasaPlug

ACTION_TIMEOUT = 20.0
# 30 days of hourly power is five requests to the plug.
HISTORY_TIMEOUT = 30.0
# python-kasa waits up to 5 minutes for the download and the flash.
FIRMWARE_TIMEOUT = 360.0


class PlugConfig(Value):
    led: bool | None = Field(default=None, description="Its status light is on")
    auto_off: bool | None = Field(
        default=None, description="It switches off auto_off_minutes after it switches on"
    )
    auto_off_minutes: int | None = None
    auto_off_at: Timestamp | None = Field(default=None, description="When auto-off runs out")
    protection: int | None = Field(
        default=None, description="Overload protection: it switches off above these watts; 0 is off"
    )
    auto_update: bool | None = Field(default=None, description="It installs firmware by itself")
    after_power_cut: AfterPowerCut | None = Field(
        default=None, description="What it does when power comes back"
    )


class PlugInfo(Value):
    model: str
    firmware: str | None = None
    latest_firmware: str | None = None
    update_available: bool | None = Field(
        default=None, description="None until a check for firmware"
    )
    signal_level: int | None = Field(default=None, description="Wi-Fi, 0-3")
    rssi: int | None = Field(default=None, description="Wi-Fi, dBm")
    cloud: bool | None = Field(default=None, description="Connected to TP-Link's cloud")


class PlugState(State):
    on: bool
    kept_on: bool = Field(description="Shelter never switches it off, nor anything that can")
    on_since: Timestamp | None = None
    power: float | None = Field(default=None, description="Watts")
    voltage: float | None = Field(default=None, description="Volts")
    current: float | None = Field(default=None, description="Amperes")
    energy_today: float | None = Field(default=None, description="kWh")
    energy_month: float | None = Field(default=None, description="kWh")
    overloaded: bool = False
    auto_off_range: Range | None = Field(default=None, description="Minutes")
    protection_range: Range | None = Field(default=None, description="Watts")
    config: PlugConfig
    info: PlugInfo


def plug_state(device: KasaPlug, kept_on: bool) -> PlugState:
    reading = device.reading()
    return PlugState(
        on=reading.on,
        kept_on=kept_on,
        on_since=reading.on_since,
        power=reading.power,
        voltage=reading.voltage,
        current=reading.current,
        energy_today=reading.energy_today,
        energy_month=reading.energy_month,
        overloaded=reading.overloaded,
        auto_off_range=AUTO_OFF_MINUTES if reading.auto_off is not None else None,
        protection_range=reading.protection_range,
        config=PlugConfig(
            led=reading.led,
            auto_off=reading.auto_off,
            auto_off_minutes=reading.auto_off_minutes,
            auto_off_at=reading.auto_off_at,
            protection=reading.protection,
            auto_update=reading.auto_update,
            after_power_cut=reading.after_power_cut,
        ),
        info=PlugInfo(
            model=reading.model,
            firmware=reading.firmware,
            latest_firmware=reading.latest_firmware,
            update_available=reading.update_available,
            signal_level=reading.signal_level,
            rssi=reading.rssi,
            cloud=reading.cloud,
        ),
    )


class Plug(TapoDevice[PlugState, KasaPlug]):
    def __init__(self, local_id: str, name: str, *, kept_on: bool) -> None:
        # Guests see its readings; only an owner changes it.
        super().__init__(local_id, name, guests=True)
        self._kept_on = kept_on

    @property
    def kept_on(self) -> bool:
        return self._kept_on

    def _state_of(self, device: KasaPlug) -> PlugState:
        return plug_state(device, self._kept_on)

    @action(
        "Change a plug. Only the given fields change: on/off, its LED, auto-off (it switches "
        "off a number of minutes after it switches on), overload protection in watts (0 turns "
        "it off) and firmware auto-update. A plug kept on refuses each change that can cut "
        "its power.",
        timeout=ACTION_TIMEOUT,
    )
    async def set(
        self,
        on: bool | None = None,
        led: bool | None = None,
        auto_off: bool | None = None,
        auto_off_minutes: Annotated[int, Within("auto_off_range")] | None = None,
        protection: Annotated[
            int, Within("protection_range"), Field(description="Watts; 0 turns it off")
        ]
        | None = None,
        auto_update: bool | None = None,
    ) -> None:
        async with self._lock:
            device = self._reachable()
            config = self.state.config
            if on is False:
                self._refuse_if_kept_on("switch it off")
            if auto_off or (auto_off is None and config.auto_off and auto_off_minutes):
                self._refuse_if_kept_on("set auto-off, which switches it off")
            if protection:
                self._refuse_if_kept_on("set overload protection, which switches it off")
            if auto_update:
                self._refuse_if_kept_on("turn on firmware auto-update, which restarts it")
            if led is not None:
                await device.set_led(led)
            if auto_off is not None or auto_off_minutes is not None:
                await device.set_auto_off(auto_off, auto_off_minutes)
            if protection is not None:
                await device.set_protection(protection)
            if auto_update is not None:
                await device.set_auto_update(auto_update)
            if on is not None:
                await device.switch(on)
            await self._reread(device)

    @action(
        "Switch a plug on if it is off, or off if it is on. A plug kept on refuses to switch off.",
        timeout=ACTION_TIMEOUT,
    )
    async def toggle(self) -> None:
        async with self._lock:
            device = self._reachable()
            if self.state.on:
                self._refuse_if_kept_on("switch it off")
            await device.switch(not self.state.on)
            await self._reread(device)

    @action("Ask TP-Link whether newer firmware exists for a plug.", timeout=ACTION_TIMEOUT)
    async def check_firmware(self) -> None:
        async with self._lock:
            device = self._reachable()
            await device.check_firmware()
            self.state = self._state_of(device)

    @action(
        "Install the newer firmware that a check found. The plug restarts, which cuts its "
        "power. A plug kept on refuses.",
        confirm=True,
        timeout=FIRMWARE_TIMEOUT,
    )
    async def update_firmware(self) -> None:
        self._refuse_if_kept_on("install firmware, which restarts it")
        async with self._lock:
            device = self._reachable()
            await device.update_firmware()
            await self._reread(device)

    @action(
        "Restart a plug, which cuts its power for a moment. A plug kept on refuses.",
        confirm=True,
        timeout=ACTION_TIMEOUT,
    )
    async def reboot(self) -> None:
        self._refuse_if_kept_on("restart it")
        async with self._lock:
            await self._reachable().reboot()
        # It answers again once it is back; until then its polls fail.

    @query(
        "A plug's power over time, in watts: its mean every 5 minutes up to 24 h, every hour "
        "for 7 and 30 days.",
        guests=True,
        agent=True,
        timeout=HISTORY_TIMEOUT,
    )
    async def power_history(self, range: PowerRange = "24h") -> SeriesData:
        async with self._lock:
            return await power_series(self._reachable(), range)

    @query(
        "The energy a plug used, in kWh: each day of the last 30 days, or each month of the "
        "last 12.",
        guests=True,
        agent=True,
        timeout=HISTORY_TIMEOUT,
    )
    async def energy_history(self, range: EnergyRange = "30d") -> SeriesData:
        async with self._lock:
            return await energy_series(self._reachable(), range)

    def capture(self) -> Call:
        return Call(target=self.id, op="tapo.plug.set", args={"on": self.state.on})

    def _refuse_if_kept_on(self, what: str) -> None:
        if self._kept_on:
            raise PermissionDenied(
                f"{self.name} is kept on, so Shelter does not {what}. An owner can list it "
                "under the connection's Plugs that may switch off."
            )
