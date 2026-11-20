"""One light as the plugin needs it, and `KasaLight`, a Tapo light through python-kasa."""

import logging
from dataclasses import dataclass
from typing import Protocol

from kasa import Device, Module
from kasa.interfaces import Light, LightEffect, LightState
from shelter_core import InvalidArguments

EFFECT_OFF = LightEffect.LIGHT_EFFECTS_OFF


@dataclass(frozen=True, slots=True)
class Reading:
    """What a light reports. `color_temp` is 0 while the light is in color mode."""

    on: bool
    brightness: int | None = None
    hue: int | None = None
    saturation: int | None = None
    color_temp: int | None = None
    effect: str | None = None  # None when no effect runs


class LightDevice(Protocol):
    @property
    def key(self) -> str:
        """Stable id: model + end of the MAC, e.g. `l530_d9f44f`. The entity's local id."""
        ...

    @property
    def host(self) -> str: ...
    @property
    def name(self) -> str: ...
    @property
    def model(self) -> str: ...
    @property
    def capabilities(self) -> frozenset[str]:
        """The `tapo.light` capabilities it has."""
        ...

    @property
    def effects(self) -> tuple[str, ...]: ...
    @property
    def temp_range(self) -> tuple[int, int] | None: ...

    async def read(self) -> Reading:
        """Fetch the current state from the device."""
        ...

    async def set_state(
        self,
        *,
        on: bool | None = None,
        brightness: int | None = None,
        hue: int | None = None,
        saturation: int | None = None,
        color_temp: int | None = None,
    ) -> None:
        """One request. Giving any light field without `on` turns the light on."""
        ...

    async def set_effect(self, effect: str | None, brightness: int | None = None) -> None:
        """Start a built-in effect, or stop the running one with None."""
        ...

    async def close(self) -> None: ...


def device_key(model: str, mac: str) -> str:
    return f"{model.lower()}_{mac.replace(':', '').replace('-', '').lower()[-6:]}"


class KasaLight:
    """A Tapo light through python-kasa (KLAP; needs Third-Party Compatibility on)."""

    def __init__(self, device: Device) -> None:
        self._dev = device

    @property
    def key(self) -> str:
        return device_key(self._dev.model, self._dev.mac)

    @property
    def host(self) -> str:
        return self._dev.host

    @property
    def name(self) -> str:
        return self._dev.alias or self._dev.model

    @property
    def model(self) -> str:
        return self._dev.model

    @property
    def _light(self) -> Light:
        return self._dev.modules[Module.Light]

    @property
    def _effect(self) -> LightEffect | None:
        return self._dev.modules.get(Module.LightEffect)

    @property
    def capabilities(self) -> frozenset[str]:
        caps: set[str] = set()
        for cap, attr in (("brightness", "brightness"), ("color", "hsv")):
            if self._light.has_feature(attr):  # pyright: ignore[reportUnknownMemberType]
                caps.add(cap)
        if self.temp_range:
            caps.add("color_temp")
        if self.effects:
            caps.add("effects")
        return frozenset(caps)

    @property
    def effects(self) -> tuple[str, ...]:
        fx = self._effect
        return tuple(e for e in fx.effect_list if e != EFFECT_OFF) if fx else ()

    @property
    def temp_range(self) -> tuple[int, int] | None:
        ct = self._dev.modules.get(Module.ColorTemperature)
        return (ct.valid_temperature_range.min, ct.valid_temperature_range.max) if ct else None

    async def read(self) -> Reading:
        await self._dev.update()
        light, caps = self._light, self.capabilities
        hsv = light.hsv if "color" in caps else None
        fx = self._effect
        return Reading(
            on=self._dev.is_on,
            brightness=light.brightness if "brightness" in caps else None,
            hue=hsv.hue if hsv else None,
            saturation=hsv.saturation if hsv else None,
            color_temp=light.color_temp if "color_temp" in caps else None,
            effect=fx.effect if fx and fx.effect != EFFECT_OFF else None,
        )

    async def set_state(
        self,
        *,
        on: bool | None = None,
        brightness: int | None = None,
        hue: int | None = None,
        saturation: int | None = None,
        color_temp: int | None = None,
    ) -> None:
        if on is False:
            await self._dev.turn_off()  # pyright: ignore[reportUnknownMemberType]
            return
        state = LightState(
            light_on=on,
            brightness=brightness,
            hue=hue,
            saturation=saturation,
            color_temp=color_temp,
        )
        await self._light.set_state(state)  # pyright: ignore[reportUnknownMemberType]

    async def set_effect(self, effect: str | None, brightness: int | None = None) -> None:
        fx = self._effect
        if fx is None:
            raise InvalidArguments(f"{self.name} has no effects")
        await fx.set_effect(effect or EFFECT_OFF, brightness=brightness)  # pyright: ignore[reportUnknownMemberType]

    async def close(self) -> None:
        await self._dev.disconnect()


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
