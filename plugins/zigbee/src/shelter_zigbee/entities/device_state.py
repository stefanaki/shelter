from collections.abc import Mapping
from datetime import datetime
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError
from shelter_core import OperationFailed, Percent, State, Timestamp, Value

from shelter_zigbee.entities.endpoints import DeviceEndpoint, device_endpoints
from shelter_zigbee.entities.part import integer, number, percent
from shelter_zigbee.exposes import Description, Expose, is_action, leaves, settable
from shelter_zigbee.options import DeviceOptions

# Top-level fields of the state, so not among its values.
SUMMARY = frozenset({"battery", "linkquality"})
BATTERY = "Battery"

type UpdateState = Literal["idle", "available", "scheduled", "updating"]
UPDATE_STATES: tuple[UpdateState, ...] = ("idle", "available", "scheduled", "updating")


class FirmwareUpdate(Value):
    """Zigbee2MQTT's `update` of a device's state (inventory 5.2)."""

    state: UpdateState
    installed_version: int | None = None
    latest_version: int | None = None
    progress: float | None = Field(default=None, description="Percent, while it updates")
    remaining: int | None = Field(default=None, description="Seconds, while it updates")


class FirmwareCheck(Value):
    update_available: bool
    release_notes: str | None = None


class _RawCheck(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    update_available: bool
    release_notes: str | None = None


def read_firmware_check(data: JsonValue) -> FirmwareCheck:
    """`data`: the answer to `device/ota_update/check`."""
    try:
        raw = _RawCheck.model_validate(data)
    except ValidationError as err:
        raise OperationFailed(f"Zigbee2MQTT's firmware check does not read: {err}") from None
    return FirmwareCheck(update_available=raw.update_available, release_notes=raw.release_notes)


class DeviceInfo(Value):
    ieee_address: str
    device_type: str = Field(description="Router, EndDevice, GreenPower or Unknown")
    interview_state: str = Field(description="PENDING, IN_PROGRESS, SUCCESSFUL or FAILED")
    supported: bool = Field(description="Zigbee2MQTT knows the device")
    model: str | None = None
    vendor: str | None = None
    description: str | None = None
    model_id: str | None = None
    manufacturer: str | None = None
    firmware: str | None = None
    date_code: str | None = None
    power_source: str | None = None
    supports_ota: bool = False
    update: FirmwareUpdate | None = Field(
        default=None, description="Its firmware update, once Zigbee2MQTT has checked for one"
    )


class DeviceValue(Value):
    expose: Expose
    value: JsonValue = None


class DeviceState(State):
    battery: Percent | None = None
    link_quality: int | None = Field(default=None, description="0-255")
    last_seen: Timestamp | None = None
    writable: list[str] = Field(description="The properties `set_value` takes")
    info: DeviceInfo
    config: list[DeviceValue] = Field(description="Its settings")
    values: list[DeviceValue] = Field(description="The values its typed entities do not show")
    options: list[DeviceValue] = Field(
        description="Zigbee2MQTT's options, which `set_options` takes; null takes its default"
    )
    restart_required: bool = Field(description="Zigbee2MQTT waits for a restart to apply a change")
    endpoints: list[DeviceEndpoint] = Field(
        description="By number, each with its clusters and its bindings"
    )


def device_state(
    description: Description,
    values: Mapping[str, JsonValue],
    taken: frozenset[str],
    options: DeviceOptions,
    coordinator: str | None,
) -> DeviceState:
    """`values`: the device's last state message from Zigbee2MQTT. `taken`: the properties
    its typed entities show, so not among its config and values. `coordinator`: the
    coordinator's IEEE address, which bindings name."""
    definition = description.definition
    exposes = leaves(definition.exposes) if definition else []
    found = [e for e in exposes if e.property not in taken]
    return DeviceState(
        battery=percent(values.get("battery")),
        link_quality=integer(values.get("linkquality")),
        last_seen=read_timestamp(values.get("last_seen")),
        writable=sorted(settable_exposes(description)),
        info=DeviceInfo(
            ieee_address=description.ieee_address,
            device_type=description.type,
            interview_state=description.interview_state,
            supported=description.supported,
            model=definition.model if definition else None,
            vendor=definition.vendor if definition else None,
            description=definition.description if definition else None,
            model_id=description.model_id,
            manufacturer=description.manufacturer,
            firmware=description.software_build_id,
            date_code=description.date_code,
            power_source=description.power_source,
            supports_ota=definition.supports_ota if definition else False,
            update=firmware_update(values),
        ),
        config=[_value(e, values) for e in found if e.category == "config"],
        values=[
            _value(e, values)
            for e in found
            if e.category != "config" and e.name not in SUMMARY and not is_action(e.property or "")
        ],
        options=[_value(o, options.values) for o in device_options(description)],
        restart_required=options.restart_required,
        endpoints=device_endpoints(description, coordinator),
    )


def firmware_update(values: Mapping[str, JsonValue]) -> FirmwareUpdate | None:
    update = values.get("update")
    if not isinstance(update, dict):
        return None
    state: UpdateState | None = None
    for known in UPDATE_STATES:
        if update.get("state") == known:
            state = known
    if state is None:
        return None
    return FirmwareUpdate(
        state=state,
        installed_version=integer(update.get("installed_version")),
        latest_version=integer(update.get("latest_version")),
        progress=number(update.get("progress")),
        remaining=integer(update.get("remaining")),
    )


def is_sleepy(description: Description) -> bool:
    """A battery device sleeps between its check-ins, so it cannot take an update now."""
    return description.power_source == BATTERY


def settable_exposes(description: Description) -> dict[str, list[Expose]]:
    """By property. A colour bulb has two exposes of `color`: as xy, and as hue and
    saturation."""
    exposes = description.definition.exposes if description.definition else []
    found: dict[str, list[Expose]] = {}
    for expose in leaves(exposes):
        if expose.property and settable(expose):
            found.setdefault(expose.property, []).append(expose)
    return found


def device_options(description: Description) -> list[Expose]:
    return list(description.definition.options) if description.definition else []


def _value(expose: Expose, values: Mapping[str, JsonValue]) -> DeviceValue:
    return DeviceValue(expose=expose, value=values.get(expose.property or ""))


def read_timestamp(value: JsonValue) -> float | None:
    """`last_seen` is ISO 8601 as the connection asks; epoch milliseconds are read too."""
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value).timestamp()
        except ValueError:
            return None
    if isinstance(value, int | float) and not isinstance(value, bool):
        return value / 1000
    return None
