"""The go2rtc engine: the streams plugin's `Engine` (§5.7, §6.2).

go2rtc runs as the streams connection's process. Its streams are in its config file because
its API refuses `exec:` sources. The file's hash is in the process's environment, so go2rtc
restarts exactly when the list changes and keeps running across hub restarts otherwise.
"""

import asyncio
import base64
import hashlib
import json
import logging
from collections.abc import AsyncGenerator, AsyncIterator, Mapping, Sequence
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

import httpx
from pydantic import BaseModel, JsonValue, TypeAdapter, ValidationError
from shelter_core import OperationFailed, Processes, describe_error
from shelter_core.video import Duplex, MjpegStream, Source, StreamStatus
from websockets.asyncio.client import ClientConnection, connect

from shelter.streams.config import (
    MJPEG,
    Credentials,
    render_config,
    stream_sources,
    write_private,
)
from shelter.streams.machine import Encoder, Network
from shelter.streams.settings import StreamsSettings

PROCESS = "go2rtc"
CONFIG_FILE = "go2rtc.json"
HASH_ENV = "SHELTER_GO2RTC_CONFIG"  # in the process's env, so a new config means a restart
# Within the registry's own 60 s, so a slow start is recorded as this engine's problem.
SYNC_TIMEOUT = 50.0
# A stream's body is read for as long as someone watches.
STREAMING = httpx.Timeout(15.0, read=None)


class _Stream(BaseModel):
    # go2rtc writes null for a stream nobody has watched yet.
    producers: list[dict[str, JsonValue]] | None = None
    consumers: list[JsonValue] | None = None


_STREAMS = TypeAdapter(dict[str, _Stream])


class _Answer(BaseModel):
    sdp: str


def parse_status(data: Mapping[str, _Stream], names: Sequence[str]) -> dict[str, StreamStatus]:
    """go2rtc's streams -> each published stream's status. A producer that runs has more
    than its `url`; viewers are consumers, of the stream or its MJPEG companion (whose own
    transcoder is one of the stream's consumers)."""
    out: dict[str, StreamStatus] = {}
    for name in names:
        main = data.get(name) or _Stream()
        mjpeg = data.get(name + MJPEG) or _Stream()
        running = [p for p in main.producers or [] if p.keys() - {"url"}]
        consumers = len(main.consumers or [])
        mjpeg_viewers = len(mjpeg.consumers or [])
        viewers = consumers + mjpeg_viewers - (1 if mjpeg_viewers and consumers else 0)
        medias = [str(m).lower() for p in running for m in _list(p.get("medias"))]
        audio = any(m.startswith("audio") for m in medias) if running else None
        video = next((m for m in medias if m.startswith("video")), "")
        codec = (video.split(",")[-1].strip().split("/")[0] or None) if video else None
        out[name] = StreamStatus(bool(running) or viewers > 0, viewers, audio, codec)
    return out


def _list(value: JsonValue) -> list[JsonValue]:
    return value if isinstance(value, list) else []


class _Socket:
    """go2rtc's MSE WebSocket as a `Duplex`."""

    def __init__(self, ws: ClientConnection) -> None:
        self._ws = ws

    async def send(self, message: str | bytes) -> None:
        await self._ws.send(message)

    async def __aiter__(self) -> AsyncIterator[str | bytes]:
        async for message in self._ws:
            yield message


class Go2rtc:
    """Implements `shelter_core.video.Engine`. The registry bounds each call in time."""

    def __init__(
        self,
        *,
        settings: StreamsSettings,
        binary: Path,
        credentials: Credentials,
        processes: Processes,
        http: httpx.AsyncClient,
        log: logging.Logger,
        encoder: Encoder,
        network: Network,
        problem: str | None = None,
    ) -> None:
        self._settings = settings
        self._binary = binary
        self._config_dir = processes.directory
        self._log = log
        self._credentials = credentials
        self._processes = processes
        self._http = http
        self._base = f"http://127.0.0.1:{settings.api_port}"
        self._auth = httpx.BasicAuth(credentials.username, credentials.password)
        self.encoder: Encoder = encoder
        self.network = network
        self._problem = problem
        self._names: list[str] = []
        # Why the last sync failed, until one works.
        self._sync_failure: str | None = None

    @property
    def problem(self) -> str | None:
        return self._problem or self._sync_failure

    @property
    def config_file(self) -> Path:
        return self._config_dir / CONFIG_FILE

    async def sync(self, streams: Mapping[str, Source]) -> None:
        if self._problem:
            return
        try:
            async with asyncio.timeout(SYNC_TIMEOUT):
                await self._sync(streams)
        except Exception as err:
            why = "it did not start in time" if isinstance(err, TimeoutError) else None
            self._sync_failure = f"go2rtc did not take the streams: {why or describe_error(err)}"
            raise
        self._sync_failure = None

    async def _sync(self, streams: Mapping[str, Source]) -> None:
        rendered: dict[str, str] = {}
        for name, source in streams.items():
            rendered |= stream_sources(name, source, self.encoder, self._config_dir)
        config = render_config(self._settings, self._credentials, self.network, rendered)
        text = json.dumps(config, indent=2)
        digest = hashlib.sha256(text.encode()).hexdigest()[:16]
        write_private(self.config_file, text)
        frames = {name for name, source in streams.items() if source.kind == "frames"}
        for listing in self._config_dir.glob("*.txt"):
            if listing.stem not in frames:  # a frames source no longer published
                listing.unlink(missing_ok=True)
        state = await self._processes.ensure(
            PROCESS,
            [str(self._binary), "-config", str(self.config_file)],
            env={HASH_ENV: digest},
        )
        self._names = list(streams)
        self._log.info("go2rtc: %d stream(s), config %s, %s", len(streams), digest, state.status)

    async def status(self) -> Mapping[str, StreamStatus]:
        r = await self._http.get(f"{self._base}/api/streams", auth=self._auth)
        r.raise_for_status()
        try:
            data = _STREAMS.validate_json(r.content or b"{}")
        except ValidationError as err:
            raise OperationFailed(f"go2rtc gave a status it does not read: {err}") from None
        return parse_status(data, self._names)

    async def webrtc(self, name: str, offer: str) -> str:
        r = await self._http.post(
            f"{self._base}/api/webrtc",
            params={"src": name},
            json={"type": "offer", "sdp": offer},
            auth=self._auth,
        )
        if r.status_code != 200:
            raise OperationFailed(r.text.strip() or f"go2rtc answered {r.status_code}")
        try:
            return _Answer.model_validate_json(r.content).sdp
        except ValidationError:
            raise OperationFailed("go2rtc gave no SDP answer") from None

    @asynccontextmanager
    async def mse(self, name: str) -> AsyncGenerator[Duplex]:
        user, password = self._credentials.username, self._credentials.password
        token = base64.b64encode(f"{user}:{password}".encode()).decode()
        port = self._settings.api_port
        url = f"ws://127.0.0.1:{port}/api/ws?src={quote(name, safe='')}"
        headers = {"Authorization": f"Basic {token}"}
        async with connect(url, additional_headers=headers, max_size=None) as ws:
            yield _Socket(ws)

    async def mjpeg(self, name: str) -> MjpegStream:
        request = self._http.build_request(
            "GET", f"{self._base}/api/stream.mjpeg", params={"src": name + MJPEG}, timeout=STREAMING
        )
        r = await self._http.send(request, auth=self._auth, stream=True)
        content_type = r.headers.get("content-type", "")
        if r.status_code != 200 or not content_type.startswith("multipart/"):
            await r.aclose()
            raise OperationFailed(f"go2rtc gave no MJPEG ({r.status_code})")

        async def chunks() -> AsyncIterator[bytes]:
            try:
                async for chunk in r.aiter_bytes():
                    yield chunk
            finally:
                await r.aclose()

        return MjpegStream(chunks(), content_type)

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        failure: httpx.HTTPError | None = None
        r: httpx.Response | None = None
        async with asyncio.TaskGroup() as tasks:
            # A cold camera's exposure settles while the stream runs.
            holder = tasks.create_task(self._hold(name)) if warm_up > 0 else None
            try:
                await asyncio.sleep(warm_up)
                r = await self._http.get(
                    f"{self._base}/api/frame.jpeg", params={"src": name}, auth=self._auth
                )
            except httpx.HTTPError as err:
                # Raised here, a task group would wrap it.
                failure = err
            finally:
                if holder is not None:
                    holder.cancel()
        if failure is not None:
            raise failure
        assert r is not None
        if r.status_code != 200 or not r.content.startswith(b"\xff\xd8"):
            raise OperationFailed(f"go2rtc gave no picture ({r.status_code})")
        return r.content

    async def _hold(self, name: str) -> None:
        request = self._http.build_request(
            "GET", f"{self._base}/api/stream.mp4", params={"src": name}, timeout=STREAMING
        )
        try:
            r = await self._http.send(request, auth=self._auth, stream=True)
            try:
                async for _ in r.aiter_bytes():
                    pass
            finally:
                await r.aclose()
        except httpx.HTTPError as err:
            self._log.debug("holding %s for a snapshot failed: %s", name, describe_error(err))
