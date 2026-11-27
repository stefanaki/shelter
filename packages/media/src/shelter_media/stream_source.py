"""Anything a player can play from: a library's items, a camera's live picture, a
machine's sound."""

from abc import abstractmethod
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Literal

from pydantic import Field
from shelter_core import Entity, NotFound, State, Value
from typing_extensions import TypeVar

from shelter_media.items import MediaItem, MediaTrack

type Encode = Literal["copy", "h264"]

SUBTITLES_OFF = "off"


class PlayerProfile(Value):
    """What a player can decode, so the source can pick direct play or a transcode."""

    name: str
    containers: tuple[str, ...] = Field(description="mp4, mkv, webm, ts, …")
    video_codecs: tuple[str, ...] = Field(description="h264, hevc, vp9, av1")
    audio_codecs: tuple[str, ...] = Field(description="aac, mp3, opus, ac3, eac3, …")
    max_audio_channels: int = 6
    hls: bool = True
    max_width: int = 1920
    max_height: int = 1080
    subtitle_formats: tuple[str, ...] = ("vtt",)


class StreamRequest(Value):
    item: str | None = Field(
        default=None, description="Item id; None for the source's own stream, such as a camera's"
    )
    profile: PlayerProfile
    start: float | None = Field(default=None, description="Seconds; None resumes if possible")
    audio_track: str | None = Field(default=None, description="None: the source's default")
    subtitle: str | None = Field(
        default=None, description=f"None: the source's default; {SUBTITLES_OFF!r}: none"
    )


class SubtitleTrack(MediaTrack):
    url: str | None = Field(
        default=None, description="External WebVTT, a path the source relays; None if burned in"
    )


class UrlStream(Value):
    """A stream a player plays as it is. Its URLs are paths that the source's `relay`
    serves, so a player never holds a source's address or credentials."""

    item: MediaItem | None = Field(default=None, description="What is playing, for display")
    url: str = Field(description="A path the source relays, e.g. Videos/1/stream?static=true")
    mime: str | None = Field(default=None, description="e.g. video/mp4")
    start: float = 0.0
    duration: float | None = None
    audio_tracks: tuple[MediaTrack, ...] = ()
    audio_track: str | None = None
    subtitles: tuple[SubtitleTrack, ...] = ()
    subtitle: str | None = None
    transcoded: bool = Field(
        default=False, description="Encoded for this player: another audio track needs a reload"
    )
    session: str | None = Field(default=None, description="Source's playback session, opaque")


@dataclass(frozen=True, slots=True)
class Feed:
    """A picture (and sound), or sound alone, that needs encoding before a player can play
    it: a V4L2 device, a URL or a PulseAudio source. `encode`: `copy` sends the video as it
    comes; `h264` encodes it (in hardware when the machine can). Build one with `device`,
    `url` or `sound`."""

    kind: Literal["device", "url", "sound"]
    target: str
    encode: Encode = "copy"
    width: int | None = None
    height: int | None = None
    fps: int | None = None
    input: str | None = None  # the camera's own format: mjpeg, h264, yuyv422
    audio: str | None = None  # an ALSA device, e.g. hw:CARD=WEBCAM
    audio_channels: int = 1

    @classmethod
    def device(
        cls,
        path: str,
        *,
        width: int = 1280,
        height: int = 720,
        fps: int = 30,
        input: str = "mjpeg",
        audio: str | None = None,
        audio_channels: int = 1,
        encode: Encode | None = None,
    ) -> "Feed":
        """A V4L2 camera, with an ALSA microphone if given. By default H.264 from the camera
        is copied and anything else is encoded."""
        chosen: Encode = encode or ("copy" if input == "h264" else "h264")
        return cls("device", path, chosen, width, height, fps, input, audio, audio_channels)

    @classmethod
    def url(cls, url: str, *, encode: Encode = "copy") -> "Feed":
        """An RTSP (or other) URL, such as a network camera's."""
        return cls("url", url, encode)

    @classmethod
    def sound(cls, source: str) -> "Feed":
        """A PulseAudio source with no picture, such as a PipeWire sink's monitor."""
        return cls("sound", source)

    @property
    def size(self) -> str | None:
        return f"{self.width}x{self.height}" if self.width and self.height else None

    @property
    def has_audio(self) -> bool:
        return self.kind == "sound" or self.audio is not None

    @property
    def has_picture(self) -> bool:
        return self.kind != "sound"


type Stream = UrlStream | Feed


@dataclass(frozen=True, slots=True)
class Relayed:
    """A source's answer for a stream URL, passed on to the player as it is read. `close`
    ends the upstream response; the caller calls it once, however the body ends."""

    status: int
    headers: dict[str, str]
    body: AsyncIterator[bytes]
    close: Callable[[], Awaitable[None]]


class StreamStatus(Value):
    """Who is watching a source's stream, and how it goes."""

    streaming: bool = Field(description="Someone is watching")
    viewers: int = Field(default=0, ge=0, description="How many are watching")
    size: str | None = Field(default=None, description="Picture size, e.g. 1280x720")
    codec: str | None = Field(default=None, description="How it is encoded, e.g. h264")
    audio: bool | None = Field(default=None, description="It has sound; None: not known")
    error: str | None = Field(default=None, description="Why it does not work, in plain words")


# A default, so the interface named alone (`hub.get(StreamSource, …)`) has its own state model.
StreamSourceS = TypeVar("StreamSourceS", bound=State, default=State)


class StreamSource(Entity[StreamSourceS]):
    """Anything a player can play from. A library streams its items; a camera its
    picture."""

    @abstractmethod
    async def stream(self, request: StreamRequest) -> Stream:
        """How a player plays `request.item`, or the source's own picture. A source that
        cannot be watched now raises, and the viewer gets its error."""

    async def relay(self, path: str, query: str, headers: Mapping[str, str]) -> Relayed:
        """The bytes of a URL from a `UrlStream`: its `path`, the raw `query`, and the
        player's `Range`, `If-Range` and `Accept`."""
        raise NotFound(f"{self.name} relays no streams")

    async def streaming(self, status: StreamStatus) -> None:
        """Who is watching the source's feed now. A camera writes it into its state."""
        return None
