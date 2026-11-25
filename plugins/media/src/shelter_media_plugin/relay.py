"""Stream bytes for players, through the hub, so no player holds a source's address or
credentials."""

import asyncio
from collections.abc import AsyncIterator, Mapping

from shelter_core import OperationFailed, RouteResponse
from shelter_media import Relayed

# What says which bytes the player wants; never its token or cookies.
ASKED_HEADERS = frozenset({"range", "if-range", "accept"})
# What a stream passes back to the player: which bytes, of what. Served from the hub's origin,
# so a stream is media, a playlist or a subtitle, never a page or a script.
STREAM_HEADERS = frozenset(
    {"content-type", "content-length", "content-range", "accept-ranges", "cache-control"}
)
STREAM_TYPES = ("video/", "audio/", "application/vnd.apple.mpegurl", "application/x-mpegurl",
                "text/vtt", "application/mp4", "application/octet-stream")  # fmt: skip
# A source starting a transcode may take this long between two pieces of a segment.
CHUNK_TIMEOUT = 30.0


def asked(headers: Mapping[str, str]) -> dict[str, str]:
    return {name: value for name, value in headers.items() if name in ASKED_HEADERS}


async def passed_on(relayed: Relayed, what: str) -> RouteResponse:
    """The source's answer with only the headers and types a player may get. The body gives
    up when the source sends nothing for `CHUNK_TIMEOUT`."""
    headers = {
        name.lower(): value
        for name, value in relayed.headers.items()
        if name.lower() in STREAM_HEADERS
    }
    kind = headers.get("content-type", "application/octet-stream")
    kind = kind.split(";")[0].strip().lower()
    if not kind.startswith(STREAM_TYPES):
        await relayed.close()
        raise OperationFailed(f"{what} has type {kind!r}")
    return RouteResponse(relayed.status, headers, _paced(relayed.body), relayed.close)


async def _paced(body: AsyncIterator[bytes]) -> AsyncIterator[bytes]:
    while True:
        async with asyncio.timeout(CHUNK_TIMEOUT):
            try:
                chunk = await anext(body)
            except StopAsyncIteration:
                return
        yield chunk
