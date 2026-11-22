"""A stream's bytes through the hub (§5.4): players get hub paths without the session's key,
and the hub fetches them here with the plugin's own session."""

import asyncio
import re
from collections.abc import AsyncIterator

from shelter_core import NotFound
from shelter_core.media import Relayed

from shelter_jellyfin.server import TIMEOUT, Server

PASSED_BACK = frozenset(
    {"content-type", "content-length", "content-range", "accept-ranges", "cache-control"}
)
# Jellyfin names its key `ApiKey` in the URLs it gives and `api_key` in its playlists.
_KEY = re.compile(r"(?i)([?&])api_?key=[^&\s\"]*")


def drop_key(text: str) -> str:
    """A URL, or every URI of a playlist, without Jellyfin's key."""
    text = _KEY.sub(r"\1", text)
    text = re.sub(r"\?&+", "?", text)
    text = re.sub(r"&{2,}", "&", text)
    return re.sub(r"[?&]+(?=[\s\"]|$)", "", text, flags=re.MULTILINE)


async def relay(server: Server, path: str, query: str, headers: dict[str, str]) -> Relayed:
    """`path` under `videos/`: a file, a playlist, a segment or a subtitle. Jellyfin writes
    transcode URLs lower-case and the others capitalised."""
    # The path arrives decoded once: a `%` left in it (`%2e%2e`) or a dot segment could
    # reach another Jellyfin route once Jellyfin decodes it. A stream's own paths have none.
    segments = path.split("/")
    odd = {"", ".", ".."} & set(segments) or "%" in path or "\\" in path
    if len(segments) < 2 or segments[0].lower() != "videos" or odd:
        raise NotFound(f"no stream {path!r}")
    query = drop_key(f"?{query}")[1:]
    # Unencoded, so the length Jellyfin gives is the length the player gets.
    response = await server.open_stream(path, query, headers | {"accept-encoding": "identity"})
    passed = {k.lower(): v for k, v in response.headers.items() if k.lower() in PASSED_BACK}
    if "mpegurl" not in passed.get("content-type", "").lower():
        return Relayed(response.status_code, passed, response.aiter_bytes(), response.aclose)
    try:
        async with asyncio.timeout(TIMEOUT):
            playlist = drop_key((await response.aread()).decode()).encode()
    finally:
        await response.aclose()
    passed["content-length"] = str(len(playlist))
    return Relayed(response.status_code, passed, _once(playlist), response.aclose)


async def _once(data: bytes) -> AsyncIterator[bytes]:
    yield data
