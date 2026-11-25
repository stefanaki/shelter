"""What go2rtc's API says, read: its streams' status, a WebRTC answer, and the text messages
of its MSE socket."""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, JsonValue, TypeAdapter, ValidationError
from shelter_core import OperationFailed

from shelter_media_plugin.engine import EngineStatus
from shelter_media_plugin.go2rtc_config import MJPEG


class Go2rtcStream(BaseModel):
    # go2rtc writes null for a stream nobody has watched yet.
    producers: list[dict[str, JsonValue]] | None = None
    consumers: list[JsonValue] | None = None


STREAMS = TypeAdapter(dict[str, Go2rtcStream])


class Answer(BaseModel):
    sdp: str


class MseMessage(BaseModel):
    """A text message of go2rtc's MSE socket: `mse` with the MIME type it chose, or
    `error`."""

    type: str
    value: str = ""


def parse_status(data: Mapping[str, Go2rtcStream], names: Sequence[str]) -> dict[str, EngineStatus]:
    """go2rtc's streams -> each feed's status. A producer that runs has more than its `url`;
    viewers are consumers, of the stream or its MJPEG companion (whose own transcoder is one
    of the stream's consumers)."""
    out: dict[str, EngineStatus] = {}
    for name in names:
        main = data.get(name) or Go2rtcStream()
        mjpeg = data.get(name + MJPEG) or Go2rtcStream()
        running = [p for p in main.producers or [] if p.keys() - {"url"}]
        consumers = len(main.consumers or [])
        mjpeg_viewers = len(mjpeg.consumers or [])
        viewers = consumers + mjpeg_viewers - (1 if mjpeg_viewers and consumers else 0)
        medias = [str(m).lower() for p in running for m in _list(p.get("medias"))]
        audio = any(m.startswith("audio") for m in medias) if running else None
        video = next((m for m in medias if m.startswith("video")), "")
        codec = (video.split(",")[-1].strip().split("/")[0] or None) if video else None
        out[name] = EngineStatus(bool(running) or viewers > 0, viewers, audio, codec)
    return out


def _list(value: JsonValue) -> list[JsonValue]:
    return value if isinstance(value, list) else []


def mse_type(first: str | bytes) -> str:
    """The MIME type of the stream, from go2rtc's first message on its MSE socket."""
    message = None if isinstance(first, bytes) else mse_message(first)
    if message is not None and message.type == "error":
        raise OperationFailed(message.value or "go2rtc refused the stream")
    if message is None or message.type != "mse" or not message.value:
        raise OperationFailed("go2rtc sent no MIME type first")
    return message.value


def mse_message(text: str) -> MseMessage | None:
    try:
        return MseMessage.model_validate_json(text)
    except ValidationError:
        return None
