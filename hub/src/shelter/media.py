"""Media sources' artwork for clients, through the hub: sources may be plain-HTTP LAN servers
(mixed content on the HTTPS phone) or need credentials clients must not see (§5.4)."""

from collections import OrderedDict

from shelter_core import ConnectionUnavailable, Entity, NotFound, OperationFailed, Ref, media
from shelter_core.media import Image, MediaSource, PlayState, Stream, StreamRequest

from shelter.caller import Role
from shelter.operations import Operations, bounded

# Served from the hub's origin: a plugin must never hand clients HTML or SVG.
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp", "image/gif"})
IMAGE_WIDTHS = (160, 320, 480, 640, 960, 1280)
IMAGE_TIMEOUT = 10.0
# A source may have to start a transcode before it answers.
STREAM_TIMEOUT = 30.0
PROGRESS_TIMEOUT = 10.0
CACHE_BYTES = 64 * 1024 * 1024

type _Key = tuple[str, str, int | None]


def image_width(requested: int | None) -> int | None:
    """Round up to a few fixed widths, so the cache holds few variants per image."""
    if requested is None:
        return None
    return next((w for w in IMAGE_WIDTHS if w >= requested), IMAGE_WIDTHS[-1])


class _ImageCache:
    """An in-memory LRU, bounded by total bytes."""

    def __init__(self, max_bytes: int) -> None:
        self._max = max_bytes
        self._size = 0
        self._items: OrderedDict[_Key, Image] = OrderedDict()

    def get(self, key: _Key) -> Image | None:
        image = self._items.get(key)
        if image is not None:
            self._items.move_to_end(key)
        return image

    def put(self, key: _Key, image: Image) -> None:
        if len(image.data) > self._max // 4:
            return
        if old := self._items.pop(key, None):
            self._size -= len(old.data)
        self._items[key] = image
        self._size += len(image.data)
        while self._size > self._max:
            _, dropped = self._items.popitem(last=False)
            self._size -= len(dropped.data)


class MediaImages:
    def __init__(self, operations: Operations, *, cache_bytes: int = CACHE_BYTES) -> None:
        self._operations = operations
        self._cache = _ImageCache(cache_bytes)

    async def image(self, source_id: str, ref: str, width: int | None, role: Role) -> Image:
        """The artwork `ref` of a source `role` may see, about `width` pixels wide."""
        width = image_width(width)
        try:
            entity, connection = running_source(self._operations, source_id)
        except ConnectionUnavailable:
            # Its entities are unknown while it is down: a guest learns nothing of it.
            if role == "guest":
                raise NotFound(f"no media source {source_id!r}") from None
            raise
        if role == "guest" and not entity.guests:
            raise NotFound(f"no media source {source_id!r}")
        key = (source_id, ref, width)
        if cached := self._cache.get(key):
            return cached
        what = f"{source_id} image"
        image = await bounded(what, IMAGE_TIMEOUT, connection.image(Ref(entity), ref, width))
        if image.content_type not in IMAGE_TYPES:
            raise OperationFailed(f"{what} has type {image.content_type!r}")
        self._cache.put(key, image)
        return image


async def stream(operations: Operations, request: StreamRequest) -> Stream:
    """How a stream player plays `request.item`, from the item's source."""
    source_id, _ = media.split_item_id(request.item)
    entity, connection = running_source(operations, source_id)
    call = connection.stream(Ref(entity), request)
    return await bounded(f"{source_id} stream", STREAM_TIMEOUT, call)


async def progress(
    operations: Operations, item: str, position: float, state: PlayState, session: str | None
) -> None:
    """Tell `item`'s source where a stream player is in it."""
    source_id, _ = media.split_item_id(item)
    entity, connection = running_source(operations, source_id)
    call = connection.progress(Ref(entity), item, position, state, session)
    await bounded(f"{source_id} progress", PROGRESS_TIMEOUT, call)


def running_source(operations: Operations, source_id: str) -> tuple[Entity, media.Source]:
    """A `media_source` entity and its running connection."""
    entity, connection = operations.target(source_id)
    if not issubclass(entity.type, MediaSource) or not isinstance(connection, media.Source):
        raise NotFound(f"no media source {source_id!r}")
    return entity, connection
