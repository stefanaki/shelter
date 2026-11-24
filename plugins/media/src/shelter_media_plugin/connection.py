"""The media connection's byte proxy (§7.2): `image/<library>/<ref>?w=<width>`, artwork for
`<img>`, and `stream/<source>/<path>`, a stream's bytes for `<video>`."""

from collections.abc import Generator
from contextlib import contextmanager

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
)
from shelter_media import Image, Library, LibraryState, StreamSource

from shelter_media_plugin.images import MAX_WIDTH, MIN_WIDTH, ImageCache, checked, image_width
from shelter_media_plugin.relay import asked, passed_on
from shelter_media_plugin.settings import MediaSettings

IMAGE_TIMEOUT = 10.0
# A source may have to start a transcode before it answers.
STREAM_TIMEOUT = 30.0
# A ref names one version of an image (Jellyfin's tag), so a browser may keep it.
IMAGE_CACHE_CONTROL = "private, max-age=86400"
# The proxies' types: an interface is generic in its state model, and a proxy's is any of it.
LIBRARY: type[Library[LibraryState]] = Library
STREAM_SOURCE: type[StreamSource[State]] = StreamSource


class Media(Connection[MediaSettings]):
    def __init__(self, host: ConnectionHost[MediaSettings]) -> None:
        super().__init__(host)
        self._images = ImageCache()
        self.route("image/{library}/{ref:path}", self._image, guests=True, timeout=IMAGE_TIMEOUT)
        self.route("stream/{source}/{path:path}", self._stream, guests=True, timeout=STREAM_TIMEOUT)

    async def start(self) -> None:
        pass

    async def _image(self, request: RouteRequest) -> RouteResponse:
        library_id, ref = request.values["library"], request.values["ref"]
        width = image_width(_width(request.params.get("w")))
        with _hidden_from_guests(request.caller, library_id):
            library = self._visible(LIBRARY, library_id, request.caller)
            image = await self._image_of(library, ref, width)
        headers = {"content-type": image.content_type, "cache-control": IMAGE_CACHE_CONTROL}
        return RouteResponse(200, headers, image.data)

    async def _image_of(self, library: Library[LibraryState], ref: str, width: int | None) -> Image:
        key = (library.id, ref, width)
        image = self._images.get(key)
        if image is None:
            image = checked(await library.image(ref, width), f"{library.id} image")
            self._images.put(key, image)
        return image

    async def _stream(self, request: RouteRequest) -> RouteResponse:
        source_id = request.values["source"]
        with _hidden_from_guests(request.caller, source_id):
            source = self._visible(STREAM_SOURCE, source_id, request.caller)
            relayed = await source.relay(
                request.values["path"], request.query, asked(request.headers)
            )
        return await passed_on(relayed, f"{source_id} stream")

    def _visible[E: Entity[State]](self, type: type[E], entity_id: str, caller: Caller) -> E:
        """A proxy of the running source `entity_id`, if `caller` may see it."""
        if caller.role == "guest":
            listed = self.hub.entities(type)
            if not any(info.id == entity_id and info.guests for info in listed):
                raise NotFound(f"no media source {entity_id!r}")
        source = self.hub.get(type, entity_id)
        # Reading a member finds the entity now: it raises while its connection is down, or
        # if it is not of `type`, before a cached image is served.
        _ = source.status
        return source


@contextmanager
def _hidden_from_guests(caller: Caller, entity_id: str) -> Generator[None]:
    """A guest learns nothing of a source whose connection is down."""
    try:
        yield
    except ConnectionUnavailable:
        if caller.role == "guest":
            raise NotFound(f"no media source {entity_id!r}") from None
        raise


def _width(value: str | None) -> int | None:
    if value is None:
        return None
    if not value.isdecimal() or not MIN_WIDTH <= int(value) <= MAX_WIDTH:
        raise InvalidArguments(f"w must be a width from {MIN_WIDTH} to {MAX_WIDTH}")
    return int(value)
