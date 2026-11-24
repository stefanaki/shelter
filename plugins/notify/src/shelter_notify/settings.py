from pydantic import Field
from shelter_core import Settings


class NotifySettings(Settings):
    subject: str = Field(
        default="mailto:shelter@localhost",
        pattern=r"^(mailto:|https://)\S+$",
        description=(
            "Whom the push services may contact about this sender: a mailto: or https: address"
        ),
    )
