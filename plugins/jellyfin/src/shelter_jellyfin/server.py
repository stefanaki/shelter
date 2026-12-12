import asyncio
from collections.abc import Callable, Mapping
from typing import Literal

import httpx
from pydantic import BaseModel, JsonValue, TypeAdapter, ValidationError
from shelter_core import (
    NotFound,
    OperationFailed,
    OperationTimeout,
    describe_error,
)
from shelter_media import MediaSort

from shelter_jellyfin.dto import Dto, Item, ItemPage, PlaybackInfo, SystemInfo

# Fields asked for on every item list: enough for a MediaItem, nothing heavy (no overviews).
# The path and provider ids name a film Jellyfin could not identify, and find one held twice.
ITEM_FIELDS = "PrimaryImageAspectRatio,ChildCount,Path,ProviderIds"
PLAYABLE_TYPES = "Movie,Episode,Video,MusicVideo"
CHILD_ORDER = "ParentIndexNumber,IndexNumber,SortName"  # seasons, episodes, then by name
# A sort's fields; names break ties A to Z, and the other fields run newest or highest first.
# `reverse` turns every field, ties included.
SORT_FIELDS: dict[MediaSort, tuple[str, ...]] = {
    "title": ("SortName",),
    "added": ("DateCreated", "SortName"),
    "released": ("ProductionYear", "PremiereDate", "SortName"),
    "rating": ("CommunityRating", "SortName"),
}
TIMEOUT = 15.0
# A segment waits for the transcode to reach it; the hub bounds each piece of the body too.
STREAM_READ = 60.0

type Params = Mapping[str, str | int]
type Report = Literal["start", "progress", "stopped"]

REPORT_PATHS: dict[Report, str] = {
    "start": "/Sessions/Playing",
    "progress": "/Sessions/Playing/Progress",
    "stopped": "/Sessions/Playing/Stopped",
}


_ITEMS = TypeAdapter(list[Item])


def order(sort: MediaSort | None, reverse: bool, unwatched: bool, own: str) -> dict[str, str]:
    """The `/Items` parameters that sort and filter a list; none when nothing is asked. `own`
    is the list's own ascending order, which `reverse` turns when no sort is asked."""
    params: dict[str, str] = {}
    if sort is not None or reverse:
        fields = SORT_FIELDS[sort] if sort is not None else tuple(own.split(","))
        ascending = (sort is None or f == "SortName" for f in fields)
        params["SortBy"] = ",".join(fields)
        params["SortOrder"] = ",".join(
            "Ascending" if up != reverse else "Descending" for up in ascending
        )
    if unwatched:
        params["Filters"] = "IsUnplayed"
    return params


class _User(Dto):
    id: str


class _Auth(Dto):
    access_token: str
    user: _User


class Server:
    """One Jellyfin user's session on one server, through the hub's HTTP client."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        url: str,
        username: str,
        password: str,
        *,
        version: str,
    ) -> None:
        self._http = http
        self._url = url.rstrip("/")
        self._username = username
        self._password = password
        self._version = version
        self._device_id = ""
        self._token = ""
        self._user_id = ""
        self._login = asyncio.Lock()

    def _headers(self) -> dict[str, str]:
        auth = (
            f'MediaBrowser Client="Shelter", Device="Shelter hub", DeviceId="{self._device_id}", '
            f'Version="{self._version}"'
        )
        token = f', Token="{self._token}"' if self._token else ""
        return {"Authorization": auth + token}

    async def _send(
        self,
        method: str,
        path: str,
        *,
        params: Params | None,
        json: JsonValue,
        wait: float = TIMEOUT,
    ) -> httpx.Response:
        try:
            async with asyncio.timeout(wait):
                # The socket's own timeout too: the shared client's is shorter than a warm-up.
                return await self._http.request(
                    method,
                    self._url + path,
                    params=params,
                    json=json,
                    headers=self._headers(),
                    timeout=wait,
                )
        except TimeoutError:
            raise OperationTimeout(f"Jellyfin did not answer in {wait:g} s") from None
        except httpx.HTTPError as err:
            raise OperationFailed(f"Jellyfin cannot be reached: {describe_error(err)}") from err

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: Params | None = None,
        json: JsonValue = None,
        wait: float = TIMEOUT,
    ) -> httpx.Response:
        """An authenticated request; logs in again once if the token was revoked."""
        sent_with = self._token
        response = await self._send(method, path, params=params, json=json, wait=wait)
        if response.status_code == 401:
            await self._renew(sent_with)
            response = await self._send(method, path, params=params, json=json, wait=wait)
        _check(response)
        return response

    async def _renew(self, sent_with: str) -> None:
        async with self._login:
            # Another request may have logged in again already; each login revokes the
            # device's previous token.
            if self._token == sent_with:
                await self._log_in()

    async def open_stream(
        self, path: str, query: str, headers: Mapping[str, str]
    ) -> httpx.Response:
        """`GET /<path>?<query>`, its body still unread: the caller closes it. Any status
        comes back; a revoked token logs in again once."""
        url = f"{self._url}/{path}" + (f"?{query}" if query else "")
        sent_with = self._token
        response = await self._open(url, headers)
        if response.status_code == 401:
            await response.aclose()
            await self._renew(sent_with)
            response = await self._open(url, headers)
        return response

    async def _open(self, url: str, headers: Mapping[str, str]) -> httpx.Response:
        timeout = httpx.Timeout(TIMEOUT, read=STREAM_READ)
        request = self._http.build_request(
            "GET", url, headers={**headers, **self._headers()}, timeout=timeout
        )
        try:
            async with asyncio.timeout(TIMEOUT):
                return await self._http.send(request, stream=True)
        except TimeoutError:
            raise OperationTimeout(f"Jellyfin did not answer in {TIMEOUT:g} s") from None
        except httpx.HTTPError as err:
            raise OperationFailed(f"Jellyfin cannot be reached: {describe_error(err)}") from err

    async def _get[M: BaseModel](self, model: type[M], path: str, **params: str | int) -> M:
        return _read(model.model_validate_json, await self._request("GET", path, params=params))

    async def login(self, device_id: str) -> None:
        """Log in as `device_id`. Wrong credentials or no server raise."""
        async with self._login:
            self._device_id = device_id
            await self._log_in()

    async def _log_in(self) -> None:
        body: JsonValue = {"Username": self._username, "Pw": self._password}
        response = await self._send("POST", "/Users/AuthenticateByName", params=None, json=body)
        if response.status_code == 401:
            raise OperationFailed(f"Jellyfin refused the login for {self._username!r}")
        _check(response)
        auth = _read(_Auth.model_validate_json, response)
        self._token, self._user_id = auth.access_token, auth.user.id

    async def info(self) -> SystemInfo:
        return await self._get(SystemInfo, "/System/Info/Public")

    async def views(self) -> list[Item]:
        return (await self._get(ItemPage, "/UserViews", userId=self._user_id)).items

    async def items(self, params: Params) -> ItemPage:
        return await self._get(
            ItemPage,
            "/Items",
            userId=self._user_id,
            Fields=ITEM_FIELDS,
            ImageTypeLimit=1,
            **params,
        )

    async def item(self, item_id: str) -> Item:
        return await self._get(Item, f"/Items/{item_id}", userId=self._user_id)

    async def ancestors(self, item_id: str) -> list[Item]:
        """The folders above an item, nearest first, up to the user's root."""
        path = f"/Items/{item_id}/Ancestors"
        response = await self._request("GET", path, params={"userId": self._user_id})
        return _read(_ITEMS.validate_json, response)

    async def resume(self, limit: int) -> list[Item]:
        page = await self._get(
            ItemPage,
            "/UserItems/Resume",
            userId=self._user_id,
            limit=limit,
            MediaTypes="Video",
            Fields=ITEM_FIELDS,
        )
        return page.items

    async def latest(self, limit: int, library: str | None = None) -> list[Item]:
        """What was added last: films and episodes, or anything in one `library` (view)."""
        params: dict[str, str | int] = {"userId": self._user_id, "limit": limit}
        params |= {"parentId": library} if library else {"IncludeItemTypes": PLAYABLE_TYPES}
        response = await self._request(
            "GET", "/Items/Latest", params={**params, "Fields": ITEM_FIELDS}
        )
        return _read(_ITEMS.validate_json, response)

    async def next_up(self, limit: int, series: str | None = None) -> list[Item]:
        params: dict[str, str | int] = {"userId": self._user_id, "limit": limit}
        if series:
            params["seriesId"] = series
        return (await self._get(ItemPage, "/Shows/NextUp", Fields=ITEM_FIELDS, **params)).items

    async def episodes(self, series: str) -> list[Item]:
        """Every episode of a series, in season order. Unpaged: the page shows every season."""
        page = await self._get(
            ItemPage,
            f"/Shows/{series}/Episodes",
            userId=self._user_id,
            Fields=ITEM_FIELDS,
            ImageTypeLimit=1,
        )
        return page.items

    async def set_played(self, item_id: str, played: bool) -> None:
        method = "POST" if played else "DELETE"
        params = {"userId": self._user_id}
        await self._request(method, f"/UserPlayedItems/{item_id}", params=params)

    async def playback_info(self, item_id: str, body: Mapping[str, JsonValue]) -> PlaybackInfo:
        payload: JsonValue = {"UserId": self._user_id, **body}
        response = await self._request("POST", f"/Items/{item_id}/PlaybackInfo", json=payload)
        return _read(PlaybackInfo.model_validate_json, response)

    async def report(self, event: Report, body: Mapping[str, JsonValue]) -> None:
        await self._request("POST", REPORT_PATHS[event], json=dict(body))

    async def image(
        self, item_id: str, kind: str, tag: str, width: int | None
    ) -> tuple[bytes, str]:
        params: dict[str, str | int] = {"tag": tag, "quality": 85}
        if width:
            params["maxWidth"] = width
        response = await self._request("GET", f"/Items/{item_id}/Images/{kind}", params=params)
        return response.content, response.headers.get("content-type", "").split(";")[0].strip()

    async def fetch(self, path: str, wait: float) -> None:
        """Jellyfin extracts an embedded subtitle on its first request: ask for it early."""
        await self._request("GET", path, wait=wait)


def _check(response: httpx.Response) -> None:
    if response.status_code == 404:
        raise NotFound(f"Jellyfin has no {response.request.url.path}")
    if not response.is_success:
        raise OperationFailed(f"Jellyfin answered {response.status_code}")


def _read[M](validate: Callable[[bytes], M], response: httpx.Response) -> M:
    try:
        return validate(response.content)
    except ValidationError as err:
        # Only where it failed: pydantic's message quotes the answer, which may hold a token.
        fields = ", ".join(
            ".".join(str(part) for part in error["loc"]) or "the answer"
            for error in err.errors(include_input=False)
        )
        raise OperationFailed(f"Jellyfin sent an unexpected answer: {fields}") from None
