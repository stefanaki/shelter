"""A Tapo connection's settings: one device, the account it logs in with, and the polling."""

import re
from ipaddress import IPv4Address

from pydantic import Field, field_validator
from shelter_core import Secret, Settings

MAC_PATTERN = r"^[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}$"


class TapoSettings(Settings):
    username: Secret[str] = Field(description="Tapo account email")
    password: Secret[str] = Field(description="Tapo account password")
    mac: str = Field(
        pattern=MAC_PATTERN, description="The device's MAC address, as the Tapo app shows it"
    )
    host: IPv4Address | None = Field(
        default=None, description="The device's address, to try when broadcast misses it"
    )
    poll_seconds: int = Field(15, ge=5, le=300)

    @field_validator("mac")
    @classmethod
    def _one_form(cls, mac: str) -> str:
        return ":".join(re.findall("..", re.sub(r"[:-]", "", mac))).upper()
