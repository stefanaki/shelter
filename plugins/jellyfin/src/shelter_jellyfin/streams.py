"""Picking a stream for a player: direct play when it decodes the file, else a transcode.

The TV plays the stream straight from Jellyfin; the hub only picks it. `Stream.session` is
`<PlaySessionId>|<MediaSourceId>|<DirectPlay or Transcode>`, which progress reports need.
"""

import re
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import InvalidArguments
from shelter_core.media import (
    SUBTITLES_OFF,
    MediaTrack,
    Stream,
    StreamRequest,
    SubtitleTrack,
)

from shelter_jellyfin.dto import MediaSourceInfo
from shelter_jellyfin.items import PLAYABLE, media_item, seconds, ticks
from shelter_jellyfin.profile import device_profile
from shelter_jellyfin.server import Server

MAX_BITRATE = 40_000_000  # LAN: let anything the player decodes play directly
CONTAINER_MIME: dict[str, str] = {
    "mp4": "video/mp4",
    "m4v": "video/mp4",
    "mov": "video/mp4",
    "mkv": "video/x-matroska",
    "webm": "video/webm",
}
HLS_MIME = "application/vnd.apple.mpegurl"


@dataclass(frozen=True, slots=True)
class Picked:
    stream: Stream
    warm: str | None  # a server path to request now: the chosen subtitle, extracted on demand


async def pick(
    server: Server, source: str, jf: str, request: StreamRequest, stream_base: str
) -> Picked:
    """The stream of item `jf` for `request.profile`. URLs start with `stream_base`."""
    dto = await server.item(jf)
    name = dto.name or jf
    if dto.type not in PLAYABLE:
        raise InvalidArguments(f"{name} can't be played, only browsed")
    resume = seconds(dto.user_data.playback_position_ticks)
    start = request.start if request.start is not None else (resume or 0.0)

    body: dict[str, JsonValue] = {
        "DeviceProfile": device_profile(request.profile, MAX_BITRATE),
        "MaxStreamingBitrate": MAX_BITRATE,
        "StartTimeTicks": ticks(start),
        "EnableDirectPlay": True,
        "EnableDirectStream": True,
        "EnableTranscoding": True,
        "AllowVideoStreamCopy": True,
        "AllowAudioStreamCopy": True,
    }
    if request.audio_track is not None:
        body["AudioStreamIndex"] = _index(request.audio_track, "audio track")
    if request.subtitle is not None:
        off = request.subtitle == SUBTITLES_OFF
        body["SubtitleStreamIndex"] = -1 if off else _index(request.subtitle, "subtitle")
    info = await server.playback_info(jf, body)
    if not info.media_sources:
        raise InvalidArguments(f"{name} has no playable media")
    ms = info.media_sources[0]
    if request.subtitle is None and (burn := _picture_default(ms)) is not None:
        # The default subtitle is a picture (DVD, PGS): only a transcode can show it, and
        # Jellyfin burns it in only when it is asked for by index.
        info = await server.playback_info(jf, body | {"SubtitleStreamIndex": burn})
        if not info.media_sources:
            raise InvalidArguments(f"{name} has no playable media")
        ms = info.media_sources[0]
    session = info.play_session_id or ""
    key = server.token

    if ms.supports_direct_play:
        method = "DirectPlay"
        url = (
            f"{stream_base}/Videos/{jf}/stream?static=true&MediaSourceId={ms.id}"
            f"&PlaySessionId={session}&ApiKey={key}"
        )
        mime = CONTAINER_MIME.get((ms.container or "").split(",")[0])
    elif ms.transcoding_url:
        method = "Transcode"
        url = stream_base + _with_key(ms.transcoding_url, key)
        mime = HLS_MIME
    else:
        raise InvalidArguments(f"{name} can't be played on {request.profile.name}")

    audio = tuple(
        MediaTrack(id=str(s.index), label=s.display_title or f"#{s.index}", language=s.language)
        for s in ms.media_streams
        if s.type == "Audio"
    )
    subtitles = tuple(
        SubtitleTrack(
            id=str(s.index),
            label=s.display_title or f"#{s.index}",
            language=s.language,
            url=stream_base + _with_key(s.delivery_url, key)
            if s.delivery_method == "External" and s.delivery_url
            else None,
        )
        for s in ms.media_streams
        if s.type == "Subtitle"
    )

    audio_track = request.audio_track or _track(ms.default_audio_stream_index)
    subtitle = None
    if request.subtitle != SUBTITLES_OFF:
        subtitle = request.subtitle or _track(ms.default_subtitle_stream_index)
    shown = next((t for t in subtitles if t.id == subtitle), None)
    warm = shown.url.removeprefix(stream_base) if shown and shown.url else None

    stream = Stream(
        item=media_item(source, dto),
        url=url,
        mime=mime,
        start=start,
        duration=seconds(dto.run_time_ticks),
        audio_tracks=audio,
        audio_track=audio_track,
        subtitles=subtitles,
        subtitle=shown.id if shown else None,
        transcoded=method == "Transcode",
        session=f"{session}|{ms.id}|{method}",
    )
    return Picked(stream, warm)


def _with_key(path: str, key: str) -> str:
    """Jellyfin leaves `ApiKey=` empty in subtitle delivery URLs: fill it in, or add it."""
    if "ApiKey=" in path:
        return re.sub(r"ApiKey=[^&]*", f"ApiKey={key}", path)
    return f"{path}{'&' if '?' in path else '?'}ApiKey={key}"


def _picture_default(ms: MediaSourceInfo) -> int | None:
    """The default subtitle's index, if it has to be burned in."""
    index = ms.default_subtitle_stream_index
    if index is None or index < 0:
        return None
    for s in ms.media_streams:
        if s.index == index and s.type == "Subtitle":
            return index if s.delivery_method == "Encode" else None
    return None


def _index(track: str, what: str) -> int:
    if not track.isdigit():
        raise InvalidArguments(f"{track!r} is not a Jellyfin {what}")
    return int(track)


def _track(index: int | None) -> str | None:
    return None if index is None or index == -1 else str(index)
