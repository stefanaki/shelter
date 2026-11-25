"""The media connection's settings: where go2rtc is, its ports, what WebRTC offers, and
which clients may be a screen."""

from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Settings
from shelter_core.forms import ADVANCED, Labels

from shelter_media_plugin.machine import NVENC, V4L2M2M, X264, Encoder

ENCODERS = Labels(
    {
        "auto": "The best that works",
        NVENC: "NVIDIA NVENC",
        V4L2M2M: "Raspberry Pi 4",
        X264: "libx264",
    }
)


class MediaSettings(Settings):
    go2rtc: str = Field(
        default="go2rtc",
        title="go2rtc program",
        description="A path, or a name found on the hub's PATH",
    )
    # The API and RTSP listen on 127.0.0.1 only; WebRTC on every interface, for viewers.
    api_port: Annotated[int, ADVANCED] = Field(
        default=1984, ge=1, le=65535, title="go2rtc API port"
    )
    rtsp_port: Annotated[int, ADVANCED] = Field(
        default=8554, ge=1, le=65535, title="go2rtc RTSP port"
    )
    webrtc_port: Annotated[int, ADVANCED] = Field(default=8555, ge=1, le=65535, title="WebRTC port")
    interfaces: Annotated[list[str] | None, ADVANCED] = Field(
        default=None,
        title="WebRTC interfaces",
        description="The network interfaces WebRTC offers addresses on. Empty: the LAN ones "
        "and Tailscale's",
    )
    candidates: Annotated[list[str], ADVANCED] = Field(
        default_factory=list[str],
        title="More WebRTC addresses",
        description="Host and port pairs to offer besides those of the interfaces",
    )
    encoder: Annotated[Encoder | Literal["auto"], ENCODERS, ADVANCED] = Field(
        default="auto",
        title="H.264 encoder",
        description="The best that works tries NVENC, then a Raspberry Pi 4's encoder, then "
        "libx264",
    )
    allow_any_screen: Annotated[bool, ADVANCED] = Field(
        default=False,
        title="Any client is a screen",
        description="Not only the Shelter app on a TV: the TV app in a browser too",
    )
