"""The go2rtc engine: go2rtc runs as the media connection's process.

Its streams are in its config file because its API refuses `exec:` sources. The file's hash
is in the process's environment, so go2rtc restarts exactly when the list changes and keeps
running across hub restarts otherwise. It is set up with the first sync: a home without a
feed never runs it, nor tests the machine's encoders.
"""

import asyncio
import hashlib
import json
import logging
from collections.abc import AsyncIterator, Mapping, Sequence
from pathlib import Path

import httpx
from pydantic import BaseModel, JsonValue, TypeAdapter, ValidationError
from shelter_core import (
    ConnectionUnavailable,
    OperationFailed,
    Processes,
    Store,
    describe_error,
)
from shelter_media import Feed

from shelter_media_plugin.engine import EngineStatus, MjpegStream
from shelter_media_plugin.go2rtc_config import (
    MJPEG,
    Credentials,
    render_config,
    stream_sources,
    write_private,
)
from shelter_media_plugin.machine import Encoder, Machine, Network, choose_encoder, find_network
from shelter_media_plugin.settings import MediaSettings

PROCESS = "go2rtc"
CONFIG_FILE = "go2rtc.json"
HASH_ENV = "SHELTER_GO2RTC_CONFIG"  # in the process's env, so a new config means a restart
PASSWORD = "go2rtc_password"  # in the connection's store
# Within the feeds' own 60 s, so a slow start is recorded as this engine's problem.
SYNC_TIMEOUT = 50.0
# A stream's body is read for as long as someone watches.
STREAMING = httpx.Timeout(15.0, read=None)

NOT_INSTALLED = (
    "go2rtc is not installed (looked for {}): install it, or set the media connection's "
    "go2rtc program to where it is"
)
NO_FFMPEG = (
    "ffmpeg is not installed: go2rtc needs it to capture and encode "
    "(Fedora: sudo dnf install ffmpeg; Raspberry Pi OS: sudo apt install ffmpeg)"
)


class _Stream(BaseModel):
    # go2rtc writes null for a stream nobody has watched yet.
    producers: list[dict[str, JsonValue]] | None = None
    consumers: list[JsonValue] | None = None


_STREAMS = TypeAdapter(dict[str, _Stream])


def parse_status(data: Mapping[str, _Stream], names: Sequence[str]) -> dict[str, EngineStatus]:
    """go2rtc's streams -> each feed's status. A producer that runs has more than its `url`;
    viewers are consumers, of the stream or its MJPEG companion (whose own transcoder is one
    of the stream's consumers)."""
    out: dict[str, EngineStatus] = {}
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
        out[name] = EngineStatus(bool(running) or viewers > 0, viewers, audio, codec)
    return out


def _list(value: JsonValue) -> list[JsonValue]:
    return value if isinstance(value, list) else []


class Go2rtc:
    """Implements `Engine`. The feeds bound each call in time."""

    def __init__(
        self,
        *,
        settings: MediaSettings,
        machine: Machine,
        processes: Processes,
        store: Store,
        http: httpx.AsyncClient,
        log: logging.Logger,
    ) -> None:
        self._settings = settings
        self._machine = machine
        self._processes = processes
        self._store = store
        self._http = http
        self._log = log
        self._base = f"http://127.0.0.1:{settings.api_port}"
        self._credentials: Credentials | None = None
        self._encoder: Encoder | None = None
        self._network = Network((), ())
        # A missing program, found by the first sync.
        self._missing: str | None = None
        # Why the last sync failed, until one works.
        self._sync_failure: str | None = None
        self._names: list[str] = []

    @property
    def problem(self) -> str | None:
        return self._missing or self._sync_failure

    @property
    def config_file(self) -> Path:
        return self._processes.directory / CONFIG_FILE

    async def sync(self, feeds: Mapping[str, Feed]) -> None:
        try:
            async with asyncio.timeout(SYNC_TIMEOUT):
                if not await self._ready():
                    return
                await self._sync(feeds)
        except Exception as err:
            why = "it did not start in time" if isinstance(err, TimeoutError) else None
            self._sync_failure = f"go2rtc did not take the streams: {why or describe_error(err)}"
            raise
        self._sync_failure = None

    async def _ready(self) -> bool:
        """Set up once: the programs, the credentials, the encoder and the network."""
        if self._encoder is not None:
            return True
        self._missing = self._find_missing()
        if self._missing is not None:
            return False
        self._credentials = await self._load_credentials()
        self._network = await find_network(self._machine, self._settings.interfaces or None)
        self._encoder = await choose_encoder(self._machine, self._settings.encoder)
        where = ", ".join(self._network.interfaces) or "every interface"
        self._log.info("go2rtc: encoding with %s; WebRTC on %s", self._encoder, where)
        return True

    def _find_missing(self) -> str | None:
        if self._machine.which("ffmpeg") is None:
            return NO_FFMPEG
        if self._machine.which(self._settings.go2rtc) is None:
            return NOT_INSTALLED.format(self._settings.go2rtc)
        return None

    async def _load_credentials(self) -> Credentials:
        # Made once and kept: new ones would change go2rtc's config, and so restart it, on
        # every hub start.
        password = await self._store.get(PASSWORD)
        if isinstance(password, str) and password:
            return Credentials("shelter", password)
        credentials = Credentials.new()
        await self._store.set(PASSWORD, credentials.password)
        return credentials

    async def _sync(self, feeds: Mapping[str, Feed]) -> None:
        assert self._credentials is not None and self._encoder is not None
        rendered: dict[str, str] = {}
        for name, feed in feeds.items():
            rendered |= stream_sources(name, feed, self._encoder)
        config = render_config(self._settings, self._credentials, self._network, rendered)
        text = json.dumps(config, indent=2)
        digest = hashlib.sha256(text.encode()).hexdigest()[:16]
        write_private(self.config_file, text)
        binary = self._machine.which(self._settings.go2rtc) or Path(self._settings.go2rtc)
        state = await self._processes.ensure(
            PROCESS, [str(binary), "-config", str(self.config_file)], env={HASH_ENV: digest}
        )
        self._names = list(feeds)
        self._log.info("go2rtc: %d stream(s), config %s, %s", len(feeds), digest, state.status)

    def _auth(self) -> httpx.BasicAuth:
        if self._credentials is None:
            raise ConnectionUnavailable("go2rtc has not started")
        return httpx.BasicAuth(self._credentials.username, self._credentials.password)

    async def status(self) -> Mapping[str, EngineStatus]:
        if self._credentials is None:
            return {}
        r = await self._http.get(f"{self._base}/api/streams", auth=self._auth())
        r.raise_for_status()
        try:
            data = _STREAMS.validate_json(r.content or b"{}")
        except ValidationError as err:
            raise OperationFailed(f"go2rtc gave a status it does not read: {err}") from None
        return parse_status(data, self._names)

    async def mjpeg(self, name: str) -> MjpegStream:
        request = self._http.build_request(
            "GET", f"{self._base}/api/stream.mjpeg", params={"src": name + MJPEG}, timeout=STREAMING
        )
        r = await self._http.send(request, auth=self._auth(), stream=True)
        content_type = r.headers.get("content-type", "")
        if r.status_code != 200 or not content_type.startswith("multipart/"):
            await r.aclose()
            raise OperationFailed(f"go2rtc gave no MJPEG ({r.status_code})")

        async def chunks() -> AsyncIterator[bytes]:
            async for chunk in r.aiter_bytes():
                yield chunk

        return MjpegStream(chunks(), content_type, r.aclose)

    async def snapshot(self, name: str, warm_up: float) -> bytes:
        auth = self._auth()
        failure: httpx.HTTPError | None = None
        r: httpx.Response | None = None
        async with asyncio.TaskGroup() as tasks:
            # A cold camera's exposure settles while the stream runs.
            holder = tasks.create_task(self._hold(name, auth)) if warm_up > 0 else None
            try:
                await asyncio.sleep(warm_up)
                r = await self._http.get(
                    f"{self._base}/api/frame.jpeg", params={"src": name}, auth=auth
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

    async def _hold(self, name: str, auth: httpx.BasicAuth) -> None:
        request = self._http.build_request(
            "GET", f"{self._base}/api/stream.mp4", params={"src": name}, timeout=STREAMING
        )
        try:
            r = await self._http.send(request, auth=auth, stream=True)
            try:
                async for _ in r.aiter_bytes():
                    pass
            finally:
                await r.aclose()
        except httpx.HTTPError as err:
            self._log.debug("holding %s for a snapshot failed: %s", name, describe_error(err))
