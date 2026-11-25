"""A Jellyfin connection's settings: the server and the user the hub logs in as."""

from typing import cast

from pydantic import Field, model_validator
from shelter_core import Secret, Settings

URL = r"^https?://\S+$"


class JellyfinSettings(Settings):
    url: str = Field(
        pattern=URL,
        title="Server URL",
        description="Where the hub reaches the server",
        examples=["http://10.0.0.5:8096"],
    )
    username: str = Field(default="shelter", description="A Jellyfin user without admin rights")
    password: Secret[str] = Field(description="That user's password")
    name: str = Field(default="Jellyfin", description="Shown in the UI")

    @model_validator(mode="before")
    @classmethod
    def _drop_stream_url(cls, data: object) -> object:
        # v2's older settings carry `stream_url`; the hub relays every stream, so it goes.
        if isinstance(data, dict):
            return {k: v for k, v in cast(dict[str, object], data).items() if k != "stream_url"}
        return data
