import logging
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError


class _Config(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    devices: dict[str, dict[str, JsonValue]] = Field(
        default_factory=dict[str, dict[str, JsonValue]]
    )


class _Info(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    restart_required: bool = False
    config: _Config = Field(default_factory=_Config)


@dataclass(frozen=True, slots=True)
class DeviceOptions:
    """An option that `values` lacks takes Zigbee2MQTT's default."""

    values: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue])
    restart_required: bool = False


@dataclass(frozen=True, slots=True)
class Options:
    by_device: Mapping[str, Mapping[str, JsonValue]] = field(
        default_factory=dict[str, Mapping[str, JsonValue]]
    )
    restart_required: bool = False

    def of(self, ieee_address: str) -> DeviceOptions:
        return DeviceOptions(self.by_device.get(ieee_address, {}), self.restart_required)


def read_options(payload: bytes, log: logging.Logger) -> Options | None:
    """The options of a `bridge/info` message; None, logged, when it does not read."""
    try:
        info = _Info.model_validate_json(payload)
    except ValidationError as err:
        log.warning("bridge/info does not read: %s", err)
        return None
    return Options(info.config.devices, info.restart_required)
