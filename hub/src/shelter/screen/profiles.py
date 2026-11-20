"""What each kind of screen decodes, so the source picks direct play or a transcode."""

from typing import Literal

from shelter_core.media import PlayerProfile

type ProfileName = Literal["webos22", "browser"]

BROWSER = PlayerProfile(
    name="browser",
    containers=("mp4", "m4v", "webm"),
    video_codecs=("h264", "vp9", "av1"),
    audio_codecs=("aac", "mp3", "opus"),
    max_audio_channels=2,
)

WEBOS_22 = PlayerProfile(
    name="webOS 22",
    containers=("mp4", "m4v", "mov", "mkv"),
    video_codecs=("h264", "hevc"),
    audio_codecs=("aac", "mp3", "ac3", "eac3"),
)

PROFILES: dict[ProfileName, PlayerProfile] = {"webos22": WEBOS_22, "browser": BROWSER}
