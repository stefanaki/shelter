from collections.abc import Callable, Collection, Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import Entity, InvalidArguments, OneOf, Value, action

from shelter_zigbee.bridge import REQUEST_TIMEOUT
from shelter_zigbee.entities.device_state import (
    DeviceState,
    FirmwareCheck,
    FirmwareUpdate,
    device_options,
    device_state,
    firmware_update,
    is_sleepy,
    read_firmware_check,
    settable_exposes,
)
from shelter_zigbee.exposes import Description, check_value, check_value_of
from shelter_zigbee.link import Link
from shelter_zigbee.options import DeviceOptions
from shelter_zigbee.targets import check_name

# Z2M answers an interview or a configure when it ends.
INTERVIEW_TIMEOUT = 60.0
# A device that is asked to leave may take a while to answer.
REMOVE_TIMEOUT = 30.0
IDENTIFY_SECONDS = 10
# A check asks the device for its version and the update index for the newest.
FIRMWARE_CHECK_TIMEOUT = 60.0
# Z2M answers an update when it ends, 10-100 minutes on. A refusal comes at once.
UPDATE_REFUSED_WITHIN = 8.0


class OptionsChanged(Value):
    restart_required: bool = Field(
        description="Zigbee2MQTT waits for a restart to apply a change: this one or another"
    )


class FirmwareStarted(Value):
    scheduled: bool = Field(
        description="A sleepy device takes it at its next check-in; else it runs now"
    )


class Device(Entity[DeviceState]):
    """Its local id is the IEEE address, which a rename keeps."""

    def __init__(
        self,
        description: Description,
        link: Link,
        taken: frozenset[str],
        options: Callable[[str], DeviceOptions],
        coordinator: Callable[[], str | None],
        names_taken: Callable[[], Collection[str]],
    ) -> None:
        """`taken`: the properties that the device's typed entities show. `options` gives
        Zigbee2MQTT's options of a device by its IEEE address; `coordinator` the
        coordinator's IEEE address, which bindings name; `names_taken` what Zigbee2MQTT
        finds a device or a group by, which a new name may not be."""
        super().__init__(description.ieee_address, name=description.friendly_name, guests=True)
        self.description = description
        self._link = link
        self._taken = taken
        self._options = options
        self._coordinator = coordinator
        self._names_taken = names_taken
        # Also while the device has no state: one described while unavailable has none.
        self._update: FirmwareUpdate | None = None

    @property
    def endpoint(self) -> str | None:
        return None

    def show(self, values: Mapping[str, JsonValue], available: bool | None) -> None:
        """An unavailable device keeps its last state, offline: its status says it."""
        self._update = firmware_update(values)
        if available is False:
            self.offline()
        else:
            options = self._options(self.local_id)
            self.state = device_state(
                self.description, values, self._taken, options, self._coordinator()
            )

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        """Its state shows each message; it has nothing else to do with one."""

    @action(
        "Set one of a device's values or settings, by its property. The value must be one "
        "the device takes: within its range, or one of its choices.",
        # Any JSON value: the automation editor has no form for it.
        ui=False,
        timeout=REQUEST_TIMEOUT,
    )
    async def set_value(
        self, property: Annotated[str, OneOf("writable")], value: JsonValue
    ) -> None:
        exposes = settable_exposes(self.description).get(property)
        if not exposes:
            raise InvalidArguments(f"{self.name} has no {property!r} to set")
        check_value_of(exposes, value)
        await self._link.set(self.description.friendly_name, {property: value})

    @action(
        "Change Zigbee2MQTT's options for a device, such as a calibration, a precision or an "
        "occupancy timeout. Only the given options change; null puts back an option's default.",
        agent=False,
        ui=False,
        timeout=REQUEST_TIMEOUT + 2,
    )
    async def set_options(self, options: dict[str, JsonValue]) -> OptionsChanged:
        known = {o.property: o for o in device_options(self.description) if o.property}
        for key, value in options.items():
            option = known.get(key)
            if option is None:
                raise InvalidArguments(f"{self.name} has no option {key!r}")
            if value is not None:
                check_value(option, value)
        data = await self._link.bridge.request(
            "device/options", {"id": self.local_id, "options": dict(options)}
        )
        restart = isinstance(data, dict) and data.get("restart_required") is True
        return OptionsChanged(restart_required=restart)

    @action(
        "Rename a device in Zigbee2MQTT. A name it refuses (one that starts or ends with /, "
        "holds a control character, ends with / and a number, or holds + or #) or one a "
        "device or a group has is refused.",
        timeout=REQUEST_TIMEOUT + 2,
    )
    async def rename(self, name: Annotated[str, Field(min_length=1, max_length=100)]) -> None:
        check_name("device", name, self._names_taken())
        await self._link.bridge.request("device/rename", {"from": self.local_id, "to": name})

    @action(
        "Remove a device from the network. `force` deletes it from Zigbee2MQTT even when it "
        "does not answer; `block` refuses it if it tries to join again.",
        confirm=True,
        agent=False,
        timeout=REMOVE_TIMEOUT + 2,
    )
    async def remove(self, force: bool = False, block: bool = False) -> None:
        await self._link.bridge.request(
            "device/remove",
            {"id": self.local_id, "force": force, "block": block},
            timeout=REMOVE_TIMEOUT,
        )

    @action(
        "Interview a device again: read what it is and what it can do",
        agent=False,
        timeout=INTERVIEW_TIMEOUT + 2,
    )
    async def interview(self) -> None:
        await self._link.bridge.request(
            "device/interview", {"id": self.local_id}, timeout=INTERVIEW_TIMEOUT
        )

    @action(
        "Configure a device again: its bindings to the coordinator and its reporting",
        agent=False,
        timeout=INTERVIEW_TIMEOUT + 2,
    )
    async def configure(self) -> None:
        await self._link.bridge.request(
            "device/configure", {"id": self.local_id}, timeout=INTERVIEW_TIMEOUT
        )

    @action("Make a device blink or beep, to find it", timeout=REQUEST_TIMEOUT)
    async def identify(self) -> None:
        exposes = settable_exposes(self.description).get("identify")
        if not exposes:
            raise InvalidArguments(f"{self.name} cannot identify itself")
        expose = exposes[0]
        if expose.type == "numeric":
            seconds = min(IDENTIFY_SECONDS, int(expose.value_max or IDENTIFY_SECONDS))
            value: JsonValue = seconds
        else:
            value = "identify"
        await self._link.set(self.description.friendly_name, {"identify": value})

    @action(
        "Check whether a newer firmware is available for a device",
        agent=False,
        timeout=FIRMWARE_CHECK_TIMEOUT + 2,
    )
    async def check_firmware(self) -> FirmwareCheck:
        data = await self._link.bridge.request(
            "device/ota_update/check", {"id": self.local_id}, timeout=FIRMWARE_CHECK_TIMEOUT
        )
        return read_firmware_check(data)

    @action(
        "Update a device's firmware to the newest. It takes 10 to 100 minutes; the device's "
        "info follows it. A battery device takes it at its next check-in.",
        confirm=True,
        agent=False,
        timeout=UPDATE_REFUSED_WITHIN + 2,
    )
    async def update_firmware(self) -> FirmwareStarted:
        if is_sleepy(self.description):
            await self._link.bridge.request(
                "device/ota_update/schedule", {"id": self.local_id}, timeout=UPDATE_REFUSED_WITHIN
            )
            return FirmwareStarted(scheduled=True)
        await self._link.bridge.start(
            "device/ota_update/update", {"id": self.local_id}, within=UPDATE_REFUSED_WITHIN
        )
        return FirmwareStarted(scheduled=False)

    @action(
        "Stop a device's firmware update: the one that runs, or the one scheduled",
        agent=False,
        timeout=REQUEST_TIMEOUT + 2,
    )
    async def abort_firmware(self) -> None:
        if self._update is not None and self._update.state == "scheduled":
            await self._link.bridge.request("device/ota_update/unschedule", {"id": self.local_id})
        else:
            await self._link.bridge.request("device/ota_update/update/abort", {"id": self.local_id})
