"""Developer Mode on the TV expires after about 1000 h. LG's developer site renews it with
the session token from `/var/luna/preferences/devmode_enabled` on the TV."""

import asyncio
import re
from typing import Any, cast

import httpx
from shelter_core import OperationFailed

DEVMODE_URL = "https://developer.lge.com/secure/{}.dev"
TIMEOUT = 20.0


async def renew(http: httpx.AsyncClient, token: str) -> float:
    """Renew the session and return the hours left."""
    await _request(http, "ResetDevModeSession", token)
    reply = await _request(http, "CheckDevModeSession", token)
    # The time left comes back in errorMsg, as "HHH:MM:SS".
    return parse_hours(str(reply.get("errorMsg", "")))


async def _request(http: httpx.AsyncClient, endpoint: str, token: str) -> dict[str, Any]:
    """One call to LG's site. Errors never include the URL: it carries the token."""
    try:
        async with asyncio.timeout(TIMEOUT):
            r = await http.get(DEVMODE_URL.format(endpoint), params={"sessionToken": token})
    except (httpx.HTTPError, TimeoutError) as err:
        raise OperationFailed(f"{endpoint}: {type(err).__name__}") from None
    if r.status_code != 200:
        raise OperationFailed(f"{endpoint}: HTTP {r.status_code}")
    try:
        data: object = r.json()
    except ValueError:
        raise OperationFailed(f"{endpoint}: unexpected reply") from None
    if not isinstance(data, dict):
        raise OperationFailed(f"{endpoint}: unexpected reply")
    reply = cast(dict[str, Any], data)
    if reply.get("result") != "success":
        raise OperationFailed(f"{endpoint}: {reply.get('errorMsg') or reply.get('result')}")
    return reply


def parse_hours(value: str) -> float:
    m = re.fullmatch(r"(\d+):(\d{2}):(\d{2})", value.strip())
    if not m:
        raise OperationFailed(f"unexpected session time {value!r}")
    h, mi, s = map(int, m.groups())
    return round(h + mi / 60 + s / 3600, 2)
