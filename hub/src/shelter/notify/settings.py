"""`config.toml [notify]`."""

from pydantic import Field
from shelter_core import Settings


class NotifySettings(Settings):
    # Whom push services may contact about this sender (RFC 8292): a mailto: or https: URL.
    subject: str = Field(default="mailto:shelter@localhost", pattern=r"^(mailto:|https://)\S+$")
