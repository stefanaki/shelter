"""Libraries' artwork for clients, through the hub: a library may be a plain-HTTP LAN server
(mixed content on the HTTPS phone) or need credentials that clients must not see."""

from collections import OrderedDict

from shelter_core import OperationFailed
from shelter_media import Image

# Served from the hub's origin: a plugin must never hand clients HTML or SVG.
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp", "image/gif"})
IMAGE_WIDTHS = (160, 320, 480, 640, 960, 1280)
MIN_WIDTH = 16
MAX_WIDTH = 4096
CACHE_BYTES = 64 * 1024 * 1024

type ImageKey = tuple[str, str, int | None]


def image_width(requested: int | None) -> int | None:
    """Round up to a few fixed widths, so the cache holds few variants per image."""
    if requested is None:
        return None
    return next((width for width in IMAGE_WIDTHS if width >= requested), IMAGE_WIDTHS[-1])


def checked(image: Image, what: str) -> Image:
    if image.content_type not in IMAGE_TYPES:
        raise OperationFailed(f"{what} has type {image.content_type!r}")
    return image


class ImageCache:
    """An in-memory LRU, bounded by total bytes."""

    def __init__(self, max_bytes: int = CACHE_BYTES) -> None:
        self._max = max_bytes
        self._size = 0
        self._items: OrderedDict[ImageKey, Image] = OrderedDict()

    def get(self, key: ImageKey) -> Image | None:
        image = self._items.get(key)
        if image is not None:
            self._items.move_to_end(key)
        return image

    def put(self, key: ImageKey, image: Image) -> None:
        if len(image.data) > self._max // 4:
            return
        if old := self._items.pop(key, None):
            self._size -= len(old.data)
        self._items[key] = image
        self._size += len(image.data)
        while self._size > self._max:
            _, dropped = self._items.popitem(last=False)
            self._size -= len(dropped.data)
