"""go2rtc's config file: its listeners, its credentials and what it runs for each stream.

The file is JSON, which go2rtc reads as YAML. The API and RTSP listen on 127.0.0.1 with
credentials; the hub uses the API, and its ffmpeg commands publish into RTSP. WebRTC listens
on every interface: only sessions the hub negotiated get media, and they are encrypted
(DTLS-SRTP). Its candidates are the LAN and Tailscale addresses, with no STUN and no IPv6,
which got ICE connecting in milliseconds instead of seconds.

Each stream is `exec:` + an ffmpeg command: a camera's MJPEG is decoded on the CPU, made 4:2:0
and encoded in hardware where there is an encoder, else with libx264. go2rtc starts it for
the first viewer and kills it after the last. A second stream per entity (`<id>@mjpeg`)
transcodes to MJPEG for clients that can do nothing better.
"""

import os
import re
import secrets
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import JsonValue
from shelter_core.video import Source

from shelter.files import private_dir
from shelter.streams.machine import NVENC, V4L2M2M, X264, Encoder, Network
from shelter.streams.settings import StreamsSettings

MJPEG = "@mjpeg"  # suffix of the transcoding companion stream

FFMPEG = ("ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin")
OPUS = ("-c:a", "libopus", "-ar", "48000", "-b:a", "48k")
RTSP_OUT = ("-rtsp_transport", "tcp", "-f", "rtsp", "{output}")


@dataclass(frozen=True, slots=True)
class Credentials:
    username: str
    password: str

    @classmethod
    def new(cls) -> "Credentials":
        return cls("shelter", secrets.token_urlsafe(24))


def encoder_args(encoder: Encoder, fps: int) -> tuple[str, ...]:
    gop = ("-g", str(fps), "-bf", "0")
    if encoder == NVENC:
        return ("-c:v", NVENC, "-preset", "p1", "-tune", "ull", "-profile:v", "main", *gop,
                "-b:v", "4M", "-maxrate", "6M", "-bufsize", "2M")  # fmt: skip
    if encoder == V4L2M2M:
        return ("-c:v", V4L2M2M, *gop, "-b:v", "4M")
    return ("-c:v", X264, "-preset", "ultrafast", "-tune", "zerolatency", "-profile:v", "main",
            *gop, "-b:v", "3M", "-maxrate", "4M", "-bufsize", "2M")  # fmt: skip


def _quote(arg: str) -> str:
    # go2rtc splits `exec:` commands on spaces, keeping double-quoted parts together.
    if not arg or re.search(r'[\s"]', arg):
        return '"' + arg.replace('"', '\\"') + '"'
    return arg


def _exec(argv: Sequence[str]) -> str:
    return "exec:" + " ".join(_quote(a) for a in argv)


def stream_sources(name: str, source: Source, encoder: Encoder, frames_dir: Path) -> dict[str, str]:
    """go2rtc's streams for one published source: `name`, and `name@mjpeg`."""
    fps = source.fps or 30
    video = ("-vf", "format=yuv420p", *encoder_args(encoder, fps))
    out: dict[str, str] = {}
    match source.kind:
        case "device":
            (path,) = source.target
            argv = [*FFMPEG, "-f", "v4l2", "-input_format", source.input or "mjpeg"]
            if source.size:
                argv += ["-video_size", source.size]
            argv += ["-framerate", str(fps), "-i", path]
            if source.audio:
                argv += ["-f", "alsa", "-channels", str(source.audio_channels)]
                argv += ["-i", source.audio]
            argv += ["-map", "0:v"] + (["-map", "1:a"] if source.audio else [])
            argv += ["-c:v", "copy"] if source.encode == "copy" else list(video)
            if source.audio:
                argv += list(OPUS)
            out[name] = _exec([*argv, *RTSP_OUT])
        case "url":
            (url,) = source.target
            if source.encode == "copy":
                out[name] = url
            else:
                transport = ["-rtsp_transport", "tcp"] if url.startswith("rtsp") else []
                out[name] = _exec([*FFMPEG, *transport, "-i", url, *video, *OPUS, *RTSP_OUT])
        case "program":
            if source.encode == "copy":
                out[name] = _exec(source.target)
            else:  # its own output, encoded by go2rtc's ffmpeg
                out[f"{name}@raw"] = _exec(source.target)
                out[name] = f"ffmpeg:{name}@raw#video=h264"
        case "frames":  # a loop of still pictures, from an ffmpeg concat list
            listing = frames_dir / f"{name}.txt"
            lines = [f"file '{f}'\nduration {1 / fps:.4f}" for f in source.target]
            write_private(listing, "\n".join(lines) + "\n")
            argv = [*FFMPEG, "-re", "-stream_loop", "-1", "-f", "concat", "-safe", "0",
                    "-i", str(listing), "-r", str(fps), *video, *RTSP_OUT]  # fmt: skip
            out[name] = _exec(argv)
    out[name + MJPEG] = f"ffmpeg:{name}#video=mjpeg"
    return out


def render_config(
    settings: StreamsSettings,
    credentials: Credentials,
    network: Network,
    streams: Mapping[str, str],
) -> dict[str, JsonValue]:
    candidates = [f"{a}:{settings.webrtc_port}" for a in network.addresses]
    candidates += [c for c in settings.candidates if c not in candidates]
    auth: dict[str, JsonValue] = {
        "username": credentials.username,
        "password": credentials.password,
    }
    filters: dict[str, JsonValue] = {"networks": ["udp4", "tcp4"]}
    if network.interfaces:
        filters["interfaces"] = list(network.interfaces)
    return {
        "api": {"listen": f"127.0.0.1:{settings.api_port}", **auth},
        "rtsp": {"listen": f"127.0.0.1:{settings.rtsp_port}", **auth},
        "webrtc": {
            "listen": f":{settings.webrtc_port}",
            "candidates": list(candidates),
            "ice_servers": [],
            "filters": filters,
        },
        "log": {"level": "info"},
        "streams": dict(sorted(streams.items())),
    }


def write_private(path: Path, text: str) -> None:
    """Write `path` whole and readable only by this user: it may hold the credentials, and
    go2rtc may read it at any moment."""
    private_dir(path.parent)
    partial = path.with_name(f".{path.name}.partial")
    fd = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as file:
        file.write(text)
    os.replace(partial, path)
