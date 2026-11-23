"""An LG TV connection's settings: where the TV is, and its pairing and Developer Mode keys."""

from typing import Annotated

from pydantic import Field
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Managed

MAC = r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$"


class LgTvSettings(Settings):
    host: str = Field(
        title="Address",
        description="The TV's address on the LAN. Give it a fixed DHCP lease",
        examples=["10.0.0.20"],
    )
    mac: str = Field(
        default="",
        pattern=f"{MAC}|^$",
        title="MAC address",
        description="To turn the TV on with Wake-on-LAN",
        examples=["AA:BB:CC:DD:EE:FF"],
    )
    name: str = Field(default="TV", description="Shown in the UI")
    client_key: Annotated[Secret[str] | None, Managed()] = Field(
        default=None,
        title="Pairing",
        description="Set when you accept the prompt on the TV. Disconnect to pair again",
    )
    devmode_token: Annotated[Secret[str] | None, ADVANCED] = Field(
        default=None,
        title="Developer Mode token",
        description="The Developer Mode session token, so the hub renews Developer Mode",
    )
