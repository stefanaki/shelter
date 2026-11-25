"""Picking a stream for a player: direct play when it decodes the file, else a transcode.

Its URLs are Jellyfin paths with no key, which the library relays (`shelter_jellyfin.relay`).
`UrlStream.session` is `<PlaySessionId>|<MediaSourceId>|<DirectPlay or Transcode>`, which
progress reports need.
"""

from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import InvalidArguments
from shelter_media import (
    SUBTITLES_OFF,
    MediaTrack,
    StreamRequest,
    SubtitleTrack,
    UrlStream,
)

from shelter_jellyfin.dto import MediaSourceInfo
from shelter_jellyfin.items import PLAYABLE, media_item, seconds, ticks
from shelter_jellyfin.profile import device_profile
from shelter_jellyfin.relay import drop_key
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
    stream: UrlStream
    warm: str | None  # a server path to request now: the chosen subtitle, extracted on demand


async def pick(server: Server, source: str, jf: str, request: StreamRequest) -> Picked:
    """The stream of item `jf` for `request.profile`."""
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

    if ms.supports_direct_play:
        method = "DirectPlay"
        url = f"Videos/{jf}/stream?static=true&MediaSourceId={ms.id}&PlaySessionId={session}"
        mime = CONTAINER_MIME.get((ms.container or "").split(",")[0])
    elif ms.transcoding_url:
        method = "Transcode"
        url = _relayed(ms.transcoding_url)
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
            url=_relayed(s.delivery_url)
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
    warm = f"/{shown.url}" if shown and shown.url else None

    stream = UrlStream(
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


def _relayed(url: str) -> str:
    """A path Jellyfin gives (`/videos/…?ApiKey=…`) as a relay path: no key, no leading slash."""
    return drop_key(url).removeprefix("/")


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
