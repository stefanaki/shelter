"""The `screen` channel's messages (§6.3)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict
from shelter_core.media import Position, Track

from shelter.screen.profiles import ProfileName

CHANNEL = "screen"


class _Message(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")


class Hello(_Message):
    profile: ProfileName = "webos22"
    # `web`: the shell on a phone or a laptop, always a player of its own.
    kind: Literal["tv", "web"] = "tv"


class Report(_Message):
    """Where the screen is. `idle`: nothing loaded, after an end, a stop or an error."""

    state: Literal["idle", "buffering", "playing", "paused"]
    position: Position | None = None
    duration: Position | None = None
    audio_track: Track | None = None
    subtitle: Track | None = None
    error: str | None = None


class Reply(_Message):
    error: str | None = None
