"""Live video (§5.7): the `video` entity type, where a picture comes from, and the engine
that serves it.

A plugin publishes a source with `self.streams.publish`, which adds the `video` entity. The
hub keeps that entity's state. The streams plugin attaches the engine, which runs a source's
media work only while someone watches it.
"""

from collections.abc import AsyncIterator, Iterable, Mapping, Sequence
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import Field

from shelter_core.entities import EntityType

type Encode = Literal["copy", "h264"]
type SourceKind = Literal["device", "url", "program", "frames"]


class Video(EntityType, contract=True, capabilities={"live", "snapshot", "audio"}):
    """A live picture: a camera or a screen. The hub keeps its value, never the plugin."""

    streaming: bool = Field(default=False, description="On: someone is watching")
    viewers: int = Field(default=0, description="How many are watching")
    size: str | None = Field(default=None, description="Picture size, e.g. 1280x720")
    codec: str | None = Field(default=None, description="How it is encoded, e.g. h264")
    audio: bool = Field(default=False, description="It has sound")
    error: str | None = Field(default=None, description="Why it does not work, in plain words")

    def describe(self) -> str:
        if self.error:
            return f"not working: {self.error}"
        if self.streaming:
            return f"on, {self.viewers} watching"
        return "off (it turns on while someone watches it)"


@dataclass(frozen=True, slots=True)
class Source:
    """Where a stream's picture (and sound) comes from, and how it is encoded.

    `encode`: `copy` sends the video as it comes; `h264` encodes it (in hardware when the
    machine can). Build one with `device`, `url`, `program` or `frames`.
    """

    kind: SourceKind
    target: tuple[str, ...]  # (path,) | (url,) | argv | files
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
    ) -> "Source":
        """A V4L2 camera, with an ALSA microphone if given. By default H.264 from the camera
        is copied and anything else is encoded."""
        chosen: Encode = encode or ("copy" if input == "h264" else "h264")
        return cls("device", (path,), chosen, width, height, fps, input, audio, audio_channels)

    @classmethod
    def url(cls, url: str, *, encode: Encode = "copy") -> "Source":
        """An RTSP (or other) URL."""
        return cls("url", (url,), encode)

    @classmethod
    def program(cls, argv: Sequence[str], *, encode: Encode = "copy") -> "Source":
        """A program that writes MPEG-TS with H.264 to its stdout while someone watches."""
        if not argv:
            raise ValueError("Source.program needs a command")
        return cls("program", tuple(argv), encode)

    @classmethod
    def frames(cls, files: Iterable[str], *, fps: int = 10) -> "Source":
        """Still JPEGs in a loop, for tests."""
        found = tuple(str(f) for f in files)
        if not found:
            raise ValueError("Source.frames needs at least one picture")
        return cls("frames", found, "h264", fps=fps)

    @property
    def size(self) -> str | None:
        return f"{self.width}x{self.height}" if self.width and self.height else None

    @property
    def has_audio(self) -> bool:
        return self.audio is not None


@dataclass(frozen=True, slots=True)
class StreamStatus:
    """What the engine says about one stream."""

    streaming: bool  # its source runs: someone watches
    viewers: int = 0
    audio: bool | None = None  # None: not known while it does not run
    codec: str | None = None


@dataclass(frozen=True, slots=True)
class MjpegStream:
    """A `multipart/x-mixed-replace` body; the engine's source runs while it is read."""

    chunks: AsyncIterator[bytes]
    content_type: str


class Duplex(Protocol):
    """Both directions of a message stream: the engine's side of an MSE WebSocket."""

    async def send(self, message: str | bytes) -> None: ...
    def __aiter__(self) -> AsyncIterator[str | bytes]: ...


class Engine(Protocol):
    """What does the media work. Streams are named by their entity id."""

    @property
    def problem(self) -> str | None:
        """Why nothing can stream, in plain words (e.g. a program is missing)."""
        ...

    async def sync(self, streams: Mapping[str, Source]) -> None:
        """Make the engine's streams exactly these."""
        ...

    async def status(self) -> Mapping[str, StreamStatus]: ...

    async def webrtc(self, name: str, offer: str) -> str:
        """An SDP offer in, the SDP answer out (non-trickle)."""
        ...

    def mse(self, name: str) -> AbstractAsyncContextManager[Duplex]:
        """The engine's MSE WebSocket protocol, relayed as it is."""
        ...

    async def mjpeg(self, name: str) -> MjpegStream: ...

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        """One JPEG. `warm_up`: seconds to let a cold source run first."""
        ...


class Streams(Protocol):
    """A connection's live video (§5.7)."""

    def publish(self, local_id: str, name: str, source: Source, *, guests: bool = False) -> None:
        """Add the `video` entity `local_id` and serve `source` as its picture. Publishing
        again replaces the source. Who may see the entity may watch it."""
        ...

    def report(self, local_id: str, error: str | None) -> None:
        """What is wrong with the source, in plain words (None: nothing). It is the stream's
        error, and viewers are refused with it."""
        ...

    async def serve(self, engine: Engine) -> None:
        """Serve every published stream through `engine` until cancelled. One engine at a
        time; the streams plugin runs it (§6.2)."""
        ...
