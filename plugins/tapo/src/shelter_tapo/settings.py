"""A Tapo connection's settings: the account its devices log in with, and the polling."""

from ipaddress import IPv4Address
from typing import Annotated

from pydantic import Field
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Unit


class TapoSettings(Settings):
    username: Secret[str] = Field(title="Email", description="Your Tapo account's email")
    password: Secret[str] = Field(description="Your Tapo account's password")
    hosts: list[IPv4Address] = Field(
        default_factory=list[IPv4Address],
        title="Addresses",
        description="Devices to try when broadcast discovery misses them",
        examples=[["10.0.0.31"]],
    )
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        15, ge=5, le=300, title="Poll interval"
    )
    rediscover_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        300,
        ge=30,
        title="Search interval",
        description="How often to look for lights that went missing, and new ones",
    )
