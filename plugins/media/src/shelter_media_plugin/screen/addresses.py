"""Which TV a client is: its socket's address against the TVs' reported addresses."""

import asyncio
import ipaddress
import re
import socket
from collections.abc import Collection

from shelter_core import EntityInfo

RESOLVE_TIMEOUT = 3.0

type IP = ipaddress.IPv4Address | ipaddress.IPv6Address


def screen_id(tv: EntityInfo, plugins: Collection[str]) -> str:
    """The player's local id for a TV: `tv` for `lgtv.tv`, whose connection has its plugin's
    id, and `lgtv_bedroom_tv` for `lgtv_bedroom.tv`. `plugins`: every installed plugin's
    id, so the id holds while the TV's connection is down."""
    local_id = tv.id.removeprefix(f"{tv.connection}.")
    raw = local_id if tv.connection in plugins else f"{tv.connection}_{local_id}"
    cleaned = re.sub(r"[^a-z0-9_]+", "_", raw.lower()).strip("_") or "tv"
    return cleaned if cleaned[0].isalpha() else f"tv_{cleaned}"


def client_id(name: str) -> str:
    """A local id from a client's name: "Living room TV" → `living_room_tv`."""
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "screen"
    return base if base[0].isalpha() else f"screen_{base}"


def ip(address: str | None) -> IP | None:
    try:
        parsed = ipaddress.ip_address(address or "")
    except ValueError:
        return None
    if isinstance(parsed, ipaddress.IPv6Address) and parsed.ipv4_mapped:
        return parsed.ipv4_mapped
    return parsed


async def resolve(host: str | None) -> set[IP]:
    """A TV's address as IPs: itself if it is one, else what its name resolves to."""
    if not host:
        return set()
    if (parsed := ip(host)) is not None:
        return {parsed}
    try:
        async with asyncio.timeout(RESOLVE_TIMEOUT):
            infos = await asyncio.get_running_loop().getaddrinfo(
                host, None, type=socket.SOCK_STREAM
            )
    except (OSError, TimeoutError):
        return set()
    return {found for info in infos if (found := ip(str(info[4][0]))) is not None}
