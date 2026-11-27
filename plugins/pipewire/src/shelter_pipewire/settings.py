"""A PipeWire connection's settings: the outputs it offers and the players that play there."""

import re
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from shelter_core import Settings
from shelter_core.forms import ADVANCED, Suggest, Unit

LOCAL_ID = r"^[a-z][a-z0-9_]*$"
BT_ADDRESS = r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$"
ENTITY_ID = r"^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$"
WIRED = "wired"
BLUETOOTH = "bluetooth"
SCREEN = "screen"
NULL_SINK_PREFIX = "shelter_"  # the null sinks this plugin loads, one per screen output
BLUETOOTH_ID = "bluetooth"  # the entity that adds Bluetooth devices


class OutputSettings(BaseModel):
    """A speaker, a headset or a TV, reached over a cable (a sink that is always there), over
    Bluetooth (a device to connect first; its sink appears once it is), over the network by a
    screen that plays its sound (a TV's), or more than one way."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(
        pattern=LOCAL_ID,
        description="Local ID: speakers gives pipewire.speakers",
        examples=["speakers"],
    )
    name: str = Field(
        min_length=1, max_length=64, description="What people call it", examples=["Speakers"]
    )
    sink: Annotated[str, Suggest("sinks")] | None = Field(
        default=None, title="Wired sink", description="Its PipeWire sink, when it has a cable"
    )
    bluetooth: Annotated[str, Suggest("bluetooth")] | None = Field(
        default=None,
        pattern=BT_ADDRESS,
        title="Bluetooth address",
        description="Its address, when it connects over Bluetooth",
        examples=["AA:BB:CC:DD:EE:FF"],
    )
    screen: str | None = Field(
        default=None,
        pattern=ENTITY_ID,
        description="A player that plays its sound over the network: a TV's screen",
        examples=["media.tv"],
    )

    @field_validator("bluetooth")
    @classmethod
    def _upper(cls, address: str | None) -> str | None:
        return address.upper() if address else None

    @model_validator(mode="after")
    def _reachable(self) -> Self:
        if not self.sink and not self.bluetooth and not self.screen:
            raise ValueError("give a sink, a bluetooth address or a screen")
        return self

    @property
    def connections(self) -> list[str]:
        given = ((WIRED, self.sink), (BLUETOOTH, self.bluetooth), (SCREEN, self.screen))
        return [connection for connection, value in given if value]

    @property
    def null_sink(self) -> str | None:
        """The sink whose sound its screen plays."""
        return f"{NULL_SINK_PREFIX}{self.id}" if self.screen else None


class PipewireSettings(Settings):
    outputs: list[OutputSettings] = Field(min_length=1)
    players: list[str] = Field(
        default_factory=list[str],
        description="Media players whose sound plays on this machine",
        examples=[["spotify.pc"]],
    )
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        default=10, ge=2, le=300, title="Poll interval"
    )

    @model_validator(mode="after")
    def _distinct(self) -> Self:
        ids = [o.id for o in self.outputs]
        if len(set(ids)) != len(ids):
            raise ValueError("output ids must be distinct")
        if BLUETOOTH_ID in ids:
            raise ValueError(f"{BLUETOOTH_ID} is no output id: it names the Bluetooth entity")
        return self


def free_id(name: str, taken: set[str]) -> str:
    """A local id from a device's name: "EDIFIER WH700NB Pro" gives edifier_wh700nb_pro."""
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    base = base if re.match(r"^[a-z]", base) else f"bt_{base}".rstrip("_")
    local_id, n = base, 2
    while local_id in taken:
        local_id, n = f"{base}_{n}", n + 1
    return local_id
