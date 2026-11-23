"""A PipeWire connection's settings: the outputs it offers and the players that play there."""

import re
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from shelter_core import Settings
from shelter_core.forms import Suggest

LOCAL_ID = r"^[a-z][a-z0-9_]*$"
BT_ADDRESS = r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$"
WIRED = "wired"
BLUETOOTH = "bluetooth"


class OutputSettings(BaseModel):
    """One output. It is reached over a cable (a sink that is always there), over Bluetooth
    (a device to connect first; its sink appears once it is), or both."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=LOCAL_ID, description="Local id: speakers gives pipewire.speakers")
    name: str = Field(min_length=1, max_length=64, description="What people call it")
    sink: Annotated[str, Suggest("sinks")] | None = Field(
        default=None, description="Its wired PipeWire sink name (`pactl list sinks short`)"
    )
    bluetooth: Annotated[str, Suggest("bluetooth")] | None = Field(
        default=None,
        pattern=BT_ADDRESS,
        description="Its Bluetooth address (`bluetoothctl devices`)",
    )

    @field_validator("bluetooth")
    @classmethod
    def _upper(cls, address: str | None) -> str | None:
        return address.upper() if address else None

    @model_validator(mode="after")
    def _reachable(self) -> Self:
        if not self.sink and not self.bluetooth:
            raise ValueError("give a sink, a bluetooth address, or both")
        return self

    @property
    def connections(self) -> list[str]:
        return [c for c, given in ((WIRED, self.sink), (BLUETOOTH, self.bluetooth)) if given]


class PipewireSettings(Settings):
    outputs: list[OutputSettings] = Field(
        min_length=1,
        description='The outputs, e.g. [{"id": "headset", "name": "Headset", '
        '"bluetooth": "AA:BB:CC:DD:EE:FF"}]',
    )
    players: list[str] = Field(
        default_factory=list[str],
        description="Media players whose sound plays on this machine, e.g. spotify.pc",
    )
    poll_seconds: int = Field(default=10, ge=2, le=300)

    @model_validator(mode="after")
    def _distinct(self) -> Self:
        ids = [o.id for o in self.outputs]
        if len(set(ids)) != len(ids):
            raise ValueError("output ids must be distinct")
        return self


def free_id(name: str, taken: set[str]) -> str:
    """A local id from a device's name: "EDIFIER WH700NB Pro" gives edifier_wh700nb_pro."""
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    base = base if re.match(r"^[a-z]", base) else f"bt_{base}".rstrip("_")
    local_id, n = base, 2
    while local_id in taken:
        local_id, n = f"{base}_{n}", n + 1
    return local_id
