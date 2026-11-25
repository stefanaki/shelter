"""The media connection (§7.2): the screens, and the byte proxy. Its routes:
`image/<library>/<ref>?w=<width>`, artwork for `<img>`; `stream/<source>/<path>`, a stream's
bytes for `<video>`; and `live/<source>/…`, a stream source's live picture through the
engine. A WebRTC offer has a body, so it is the operation `media.webrtc`."""

import re
from typing import Annotated

from pydantic import BaseModel, Field
from shelter_core import (
    Caller,
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    Entity,
    InvalidArguments,
    NotFound,
    RouteRequest,
    RouteResponse,
    State,
    query,
)
from shelter_media import Image, Library, StreamSource

from shelter_media_plugin.engine import Engine
from shelter_media_plugin.go2rtc import PROCESS, Go2rtc
from shelter_media_plugin.images import MAX_WIDTH, MIN_WIDTH, ImageCache, checked, image_width
from shelter_media_plugin.live import LiveFeeds
from shelter_media_plugin.machine import LocalMachine, Machine
from shelter_media_plugin.relay import asked, passed_on
from shelter_media_plugin.screen.playing import ScreenTimeouts
from shelter_media_plugin.screen.service import ScreenService
from shelter_media_plugin.settings import MediaSettings
from shelter_media_plugin.viewers import Viewers

IMAGE_TIMEOUT = 10.0
# Long enough for a source to start a transcode. It bounds the whole `stream` or `relay`
# call, however many requests the source makes.
STREAM_TIMEOUT = 30.0
# A little over `STREAM_TIMEOUT`, so a client hears that the source's relay lapsed.
STREAM_ROUTE_TIMEOUT = STREAM_TIMEOUT + 1.0
# A ref names one version of an image (Jellyfin's tag), so a browser may keep it.
IMAGE_CACHE_CONTROL = "private, max-age=86400"
# The bound of a viewer's wait, through the first sync after a start, the source's `stream`,
# the engine's sync of a changed feed and a cold feed's first picture. A first sync whose
# engine starts slowly (go2rtc's own bound is 50 s) can take longer: the viewer then gets
# `OperationTimeout` and tries again, while the sync goes on.
LIVE_TIMEOUT = 40.0
LIVE_HEADERS = {"cache-control": "no-store"}
MAX_SDP = 64 * 1024
# MSE's codec strings (`avc1.640029,mp4a.40.2`): the player's, passed on to the engine.
CODECS = re.compile(r"[A-Za-z0-9.]{1,40}(,[A-Za-z0-9.]{1,40}){0,19}")


class WebRtcAnswer(BaseModel):
    sdp: str


class Media(Connection[MediaSettings]):
    def __init__(
        self,
        host: ConnectionHost[MediaSettings],
        machine: Machine | None = None,
        engine: Engine | None = None,
        screen_timeouts: ScreenTimeouts | None = None,
    ) -> None:
        super().__init__(host)
        self._screen_timeouts = screen_timeouts or ScreenTimeouts(stream=STREAM_TIMEOUT)
        self._images = ImageCache()
        self._engine = engine or Go2rtc(
            settings=self.settings,
            machine=machine or LocalMachine(),
            processes=self.processes,
            store=self.store,
            http=self.http,
            log=self.log,
        )
        self._live = LiveFeeds(self.hub, self._engine, self.log)
        self._viewers = Viewers(self._live, self._engine, self.log)
        self.route("image/{library}/{ref:path}", self._image, guests=True, timeout=IMAGE_TIMEOUT)
        self.route(
            "stream/{source}/{path:path}", self._stream, guests=True, timeout=STREAM_ROUTE_TIMEOUT
        )
        self.route("live/{source}/mse", self._mse, guests=True, timeout=LIVE_TIMEOUT)
        self.route("live/{source}/mjpeg", self._mjpeg, guests=True, timeout=LIVE_TIMEOUT)
        self.route("live/{source}/snapshot.jpg", self._snapshot, guests=True, timeout=LIVE_TIMEOUT)

    async def start(self) -> None:
        # Another would run its own go2rtc on the same ports (§5.1).
        plugins = self.hub.catalog.plugins()
        active = next((p.connections for p in plugins if self.id in p.connections), ())
        if active[:1] != (self.id,):
            other = active[0] if active else "another"
            raise InvalidArguments(f"only one media connection can run, and {other} is on")
        # It runs on from before this start: a hub restart leaves viewers watching. The
        # feeds sync it once the stream sources have come.
        self.processes.keep(PROCESS)
        self._live.watch()
        self.spawn(self._live.serve())
        ScreenService(self, self._screen_timeouts).start()

    async def stop(self) -> None:
        await self._live.off()

    async def health(self) -> str | None:
        return self._engine.problem

    @query(
        "Watch a stream source's live picture over WebRTC: the browser's SDP offer in, the "
        "answer out. The picture then flows from the engine to the browser.",
        guests=True,
        ui=False,
        timeout=LIVE_TIMEOUT,
    )
    async def webrtc(
        self,
        source: Annotated[str, Field(min_length=1, max_length=200)],
        offer: Annotated[str, Field(min_length=1, max_length=MAX_SDP)],
        caller: Caller,
    ) -> WebRtcAnswer:
        found = self._visible(StreamSource, source, caller)
        return WebRtcAnswer(sdp=await self._viewers.webrtc(found, offer))

    async def _image(self, request: RouteRequest) -> RouteResponse:
        library_id, ref = request.values["library"], request.values["ref"]
        width = image_width(_width(request.params.get("w")))
        library = self._visible(Library, library_id, request.caller)
        image = await self._image_of(library, ref, width)
        headers = {"content-type": image.content_type, "cache-control": IMAGE_CACHE_CONTROL}
        return RouteResponse(200, headers, image.data)

    async def _image_of(self, library: Library, ref: str, width: int | None) -> Image:
        key = (library.id, ref, width)
        image = self._images.get(key)
        if image is None:
            image = checked(await library.image(ref, width), f"{library.id} image")
            self._images.put(key, image)
        return image

    async def _stream(self, request: RouteRequest) -> RouteResponse:
        source_id = request.values["source"]
        source = self._visible(StreamSource, source_id, request.caller, STREAM_TIMEOUT)
        relayed = await source.relay(request.values["path"], request.query, asked(request.headers))
        return await passed_on(relayed, f"{source_id} stream")

    async def _mse(self, request: RouteRequest) -> RouteResponse:
        """Fragmented MP4 for a `SourceBuffer` of the type in `content-type`. `codecs` are
        those the player can play; the engine chooses from them."""
        codecs = request.params.get("codecs", "")
        if not CODECS.fullmatch(codecs):
            raise InvalidArguments("codecs must list the player's MSE codecs, e.g. avc1.640029")
        source = self._visible(StreamSource, request.values["source"], request.caller)
        stream = await self._viewers.mse(source, codecs)
        headers = {"content-type": stream.content_type, **LIVE_HEADERS}
        return RouteResponse(200, headers, stream.chunks, stream.close)

    async def _mjpeg(self, request: RouteRequest) -> RouteResponse:
        source = self._visible(StreamSource, request.values["source"], request.caller)
        stream = await self._viewers.mjpeg(source)
        headers = {"content-type": stream.content_type, **LIVE_HEADERS}
        return RouteResponse(200, headers, stream.chunks, stream.close)

    async def _snapshot(self, request: RouteRequest) -> RouteResponse:
        source = self._visible(StreamSource, request.values["source"], request.caller)
        jpeg = await self._viewers.snapshot(source)
        return RouteResponse(200, {"content-type": "image/jpeg", **LIVE_HEADERS}, jpeg)

    def _visible[E: Entity[State]](
        self, type: type[E], entity_id: str, caller: Caller, timeout: float | None = None
    ) -> E:
        """A proxy of the running source `entity_id`, if `caller` may see it. `timeout`
        bounds each call of its methods that are no operation (default 10 s)."""
        if caller.role == "guest":
            listed = self.hub.entities(type)
            if not any(info.id == entity_id and info.guests for info in listed):
                raise NotFound(f"no media source {entity_id!r}")
        source = self.hub.get(type, entity_id, timeout=timeout)
        # Reading a member finds the entity now: it raises while its connection is down, or
        # if it is not of `type`, before a cached image is served.
        try:
            _ = source.status
        except ConnectionUnavailable:
            # A guest learns nothing of a source whose connection is down.
            if caller.role == "guest":
                raise NotFound(f"no media source {entity_id!r}") from None
            raise
        return source


def _width(value: str | None) -> int | None:
    if value is None:
        return None
    if not value.isdecimal() or not MIN_WIDTH <= int(value) <= MAX_WIDTH:
        raise InvalidArguments(f"w must be a width from {MIN_WIDTH} to {MAX_WIDTH}")
    return int(value)
