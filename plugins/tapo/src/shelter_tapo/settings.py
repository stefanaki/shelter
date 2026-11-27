"""A Tapo connection's settings: the account its devices log in with, the plugs that may
switch off, and the polling."""

from ipaddress import IPv4Address
from typing import Annotated

from pydantic import Field
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Suggest, Unit

MAC = r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$"


class TapoSettings(Settings):
    username: Secret[str] = Field(title="Email", description="Your Tapo account's email")
    password: Secret[str] = Field(description="Your Tapo account's password")
    hosts: list[IPv4Address] = Field(
        default_factory=list[IPv4Address],
        title="Addresses",
        description="Devices to try when broadcast discovery misses them",
        examples=[["10.0.0.31"]],
    )
    switchable: list[Annotated[str, Suggest("plugs"), Field(pattern=MAC)]] = Field(
        default_factory=list[str],
        title="Plugs that may switch off",
        description=(
            "By MAC address. Every other plug is kept on: Shelter never switches it off, nor "
            "sets what can (auto-off, overload protection, firmware updates, a restart)."
        ),
        examples=[["C0:3A:55:00:00:01"]],
    )
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        15, ge=5, le=300, title="Poll interval"
    )
    rediscover_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        300,
        ge=30,
        title="Search interval",
        description="How often to look for devices that went missing, and new ones",
    )
