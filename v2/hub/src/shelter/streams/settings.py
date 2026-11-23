"""`config.toml [streams]`: where go2rtc is and the ports it listens on."""

from typing import Literal

from pydantic import Field
from shelter_core import Settings

from shelter.streams.machine import Encoder


class StreamsSettings(Settings):
    # The go2rtc program (a prerequisite): a path, or a name found on the hub's PATH.
    go2rtc: str = "go2rtc"
    # The API and RTSP listen on 127.0.0.1 only; WebRTC on every interface, for viewers.
    api_port: int = Field(default=1984, ge=1, le=65535)
    rtsp_port: int = Field(default=8554, ge=1, le=65535)
    webrtc_port: int = Field(default=8555, ge=1, le=65535)
    # Interfaces WebRTC offers addresses on. Unset: the LAN ones and Tailscale's.
    interfaces: list[str] | None = None
    # More "host:port" addresses to offer (the Tailscale address is found by itself).
    candidates: list[str] = Field(default_factory=list[str])
    # auto: the first that works of NVENC, a Raspberry Pi 4's encoder, then libx264.
    encoder: Encoder | Literal["auto"] = "auto"
