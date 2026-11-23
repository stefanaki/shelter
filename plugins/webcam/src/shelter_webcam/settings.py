"""A webcam connection's settings: which camera, the picture it sends, who may watch."""

from typing import Annotated

from pydantic import Field
from shelter_core import Settings
from shelter_core.forms import Suggest


class WebcamSettings(Settings):
    name: str = Field(default="Camera", min_length=1, max_length=64, description="Its name")
    device: Annotated[str, Suggest("cameras")] = Field(
        default="/dev/video0",
        description="The camera, by the USB port it is plugged into (or a V4L2 device path)",
    )
    # Many webcams crop their sensor for 16:9 (the C270 at 1280x720): its full 4:3 view is
    # 1280x960.
    width: int = Field(default=1280, ge=160, le=3840)
    height: int = Field(default=960, ge=120, le=2160)
    fps: int = Field(default=30, ge=1, le=60)
    audio: bool = Field(default=True, description="Send the camera's microphone with the picture")
    guests: bool = Field(
        default=False, description="Guests (and the TV) may watch too. Off: owners only"
    )
