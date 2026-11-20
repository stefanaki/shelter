"""An LG TV connection's settings: where the TV is, and its pairing and Developer Mode keys."""

from pydantic import Field
from shelter_core import Secret, Settings

MAC = r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$"


class LgTvSettings(Settings):
    host: str = Field(description="TV address on the LAN (give it a fixed DHCP lease)")
    mac: str = Field(
        default="",
        pattern=f"{MAC}|^$",
        description="TV MAC address, for turning it on with Wake-on-LAN",
    )
    name: str = Field(default="TV", description="Shown in the UI")
    client_key: Secret[str] | None = Field(
        default=None, description="Pairing key. Leave empty to pair: accept the prompt on the TV"
    )
    devmode_token: Secret[str] | None = Field(
        default=None,
        description="Developer Mode session token, to renew Dev Mode automatically",
    )
