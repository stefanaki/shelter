import logging
from collections.abc import Sequence
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError
from shelter_core import InvalidArguments, Value

SET = 0b010
# A specific expose groups generic features with a known meaning (inventory 1.4).
SPECIFIC = frozenset({"light", "switch", "fan", "cover", "lock", "climate"})
COORDINATOR = "Coordinator"


class Preset(Value):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    name: str
    value: int | float | str
    description: str | None = None


class Expose(Value):
    """What a device exposes: one value, or a group of them (inventory 1.1). Fields that only
    Home Assistant reads are dropped."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    type: str
    name: str | None = None
    label: str | None = None
    property: str | None = None
    access: int = Field(
        default=0, description="Bits: 1 published, 2 settable, 4 readable on demand"
    )
    description: str | None = None
    endpoint: str | None = None
    category: Literal["config", "diagnostic"] | None = None
    unit: str | None = None
    value_min: float | None = None
    value_max: float | None = None
    value_step: float | None = None
    value_on: bool | str | None = None
    value_off: bool | str | None = None
    value_toggle: bool | str | None = None
    values: list[int | float | str] | None = Field(default=None, description="An enum's choices")
    presets: list[Preset] = Field(default_factory=list[Preset])
    features: list["Expose"] = Field(default_factory=list["Expose"])
    item_type: "Expose | None" = None
    length_min: int | None = None
    length_max: int | None = None


class Definition(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    model: str
    vendor: str
    description: str
    exposes: list[Expose]
    supports_ota: bool = False
    options: list[Expose] = Field(default_factory=list[Expose])


class RawTarget(BaseModel):
    """`type` endpoint names `ieee_address` and `endpoint`; `type` group names `id`. Each
    field is optional, so a target of another shape leaves its binding out, not its device."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    type: str
    ieee_address: str | None = None
    endpoint: int | None = None
    id: int | None = None


class RawBinding(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    cluster: str
    target: RawTarget


class EndpointClusters(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    input: list[str] = Field(default_factory=list[str])
    output: list[str] = Field(default_factory=list[str])


class Endpoint(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    name: str | None = Field(default=None, description="As the exposes name it, such as `left`")
    bindings: list[RawBinding] = Field(default_factory=list[RawBinding])
    clusters: EndpointClusters = Field(default_factory=EndpointClusters)


class Description(BaseModel):
    """One device of `bridge/devices`."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    ieee_address: str
    friendly_name: str
    type: str = "Unknown"
    supported: bool = False
    disabled: bool = False
    definition: Definition | None = None
    power_source: str | None = None
    software_build_id: str | None = None
    date_code: str | None = None
    model_id: str | None = None
    manufacturer: str | None = None
    interview_state: str = "PENDING"
    endpoints: dict[str, Endpoint] = Field(
        default_factory=dict[str, Endpoint], description="By endpoint number"
    )


_ITEMS = TypeAdapter(list[JsonValue])


def read_devices(payload: bytes, log: logging.Logger) -> list[Description]:
    """The devices of a `bridge/devices` message, the coordinator among them. One that does
    not read is logged and left out, so it does not hide the others."""
    try:
        items = _ITEMS.validate_json(payload)
    except ValidationError as err:
        log.warning("bridge/devices does not read: %s", err)
        return []
    found: list[Description] = []
    for item in items:
        try:
            description = Description.model_validate(item)
        except ValidationError as err:
            log.warning("a device in bridge/devices does not read: %s", err)
            continue
        found.append(description)
    return found


def is_action(property: str) -> bool:
    """An action is an event, not state: Zigbee2MQTT does not keep it either."""
    return property == "action" or property.startswith("action_")


def settable(expose: Expose) -> bool:
    return bool(expose.access & SET)


def leaves(exposes: Sequence[Expose]) -> list[Expose]:
    """Each value a device has: a specific expose gives its features, a generic one is
    itself. A composite stays one value."""
    found: list[Expose] = []
    for expose in exposes:
        if expose.type in SPECIFIC:
            found.extend(feature for feature in expose.features if feature.property)
        elif expose.property:
            found.append(expose)
    return found


def check_value(expose: Expose, value: JsonValue) -> None:
    """Refuse a value that the expose does not take, with `InvalidArguments`."""
    name = expose.property or expose.name or expose.type
    match expose.type:
        case "binary":
            choices = (expose.value_on, expose.value_off, expose.value_toggle)
            allowed = [choice for choice in choices if choice is not None]
            # By type too: 1 is not True.
            if not any(type(value) is type(choice) and value == choice for choice in allowed):
                raise InvalidArguments(f"{name} takes one of {allowed}, not {value!r}")
        case "numeric":
            _check_number(expose, name, value)
        case "enum":
            if value not in (expose.values or []):
                raise InvalidArguments(f"{name} takes one of {expose.values}, not {value!r}")
        case "text":
            if not isinstance(value, str):
                raise InvalidArguments(f"{name} takes text, not {value!r}")
        case "composite":
            _check_composite(expose, name, value)
        case "list":
            _check_list(expose, name, value)
        case _:
            raise InvalidArguments(f"{name} is a {expose.type}, which is not set as a value")


def check_value_of(exposes: Sequence[Expose], value: JsonValue) -> None:
    """Refuse a value that none of the exposes of one property takes. The first one's
    reason is given."""
    first: InvalidArguments | None = None
    for expose in exposes:
        try:
            check_value(expose, value)
        except InvalidArguments as err:
            first = first or err
        else:
            return
    if first is not None:
        raise first


def _check_number(expose: Expose, name: str, value: JsonValue) -> None:
    # A preset is a named value outside the range: 65535 is "previous" for color_temp_startup.
    if any(preset.value == value for preset in expose.presets):
        return
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise InvalidArguments(f"{name} takes a number, not {value!r}")
    low, high = expose.value_min, expose.value_max
    if (low is not None and value < low) or (high is not None and value > high):
        raise InvalidArguments(f"{name} takes {_bounds(low, high)}, not {value:g}")


def _bounds(low: float | None, high: float | None) -> str:
    if low is not None and high is not None:
        return f"{low:g} to {high:g}"
    return f"at least {low:g}" if low is not None else f"at most {high:g}"


def _check_composite(expose: Expose, name: str, value: JsonValue) -> None:
    if not isinstance(value, dict):
        raise InvalidArguments(f"{name} takes an object of {_properties(expose)}")
    features = {feature.property: feature for feature in expose.features if feature.property}
    for key, item in value.items():
        feature = features.get(key)
        if feature is None:
            raise InvalidArguments(f"{name} has no {key!r}; it has {_properties(expose)}")
        # `null` clears one part, such as a lock's PIN code.
        if item is not None:
            check_value(feature, item)


def _properties(expose: Expose) -> str:
    return ", ".join(feature.property for feature in expose.features if feature.property)


def _check_list(expose: Expose, name: str, value: JsonValue) -> None:
    if not isinstance(value, list):
        raise InvalidArguments(f"{name} takes a list")
    if expose.length_min is not None and len(value) < expose.length_min:
        raise InvalidArguments(f"{name} takes at least {expose.length_min} items")
    if expose.length_max is not None and len(value) > expose.length_max:
        raise InvalidArguments(f"{name} takes at most {expose.length_max} items")
    if expose.item_type is not None:
        for item in value:
            check_value(expose.item_type, item)
