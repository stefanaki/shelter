"""A Tapo connection's settings: the account its devices log in with, and the polling."""

from ipaddress import IPv4Address

from pydantic import Field
from shelter_core import Secret, Settings


class TapoSettings(Settings):
    username: Secret[str] = Field(description="Tapo account email")
    password: Secret[str] = Field(description="Tapo account password")
    hosts: list[IPv4Address] = Field(
        default_factory=list[IPv4Address],
        description="Device addresses to try when broadcast discovery misses them",
    )
    poll_seconds: int = Field(15, ge=5, le=300)
    rediscover_seconds: int = Field(
        300, ge=30, description="How often to look for lights that went missing, and new ones"
    )
