"""The Jellyfin HTTP API: the calls the plugin makes, read into the models below."""

import asyncio
from collections.abc import Callable, Mapping
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, JsonValue, TypeAdapter, ValidationError
from pydantic.alias_generators import to_pascal
from shelter_core import (
    NotFound,
    OperationFailed,
    OperationTimeout,
    describe_error,
)

# Fields asked for on every item list: enough for a MediaItem, nothing heavy (no overviews).
ITEM_FIELDS = "PrimaryImageAspectRatio,ChildCount"
PLAYABLE_TYPES = "Movie,Episode,Video,MusicVideo"
TIMEOUT = 15.0

type Params = Mapping[str, str | int]
type Report = Literal["start", "progress", "stopped"]

REPORT_PATHS: dict[Report, str] = {
    "start": "/Sessions/Playing",
    "progress": "/Sessions/Playing/Progress",
    "stopped": "/Sessions/Playing/Stopped",
}


class Dto(BaseModel):
    """Jellyfin's JSON: PascalCase names, many fields we do not read."""

    model_config = ConfigDict(alias_generator=to_pascal, populate_by_name=True, frozen=True)


class UserData(Dto):
    playback_position_ticks: int = 0
    played: bool = False


class Item(Dto):
    """A `BaseItemDto`."""

    id: str
    name: str | None = None
    type: str = ""
    collection_type: str | None = None
    image_tags: dict[str, str] = {}
    series_id: str | None = None
    series_name: str | None = None
    series_primary_image_tag: str | None = None
    parent_index_number: int | None = None
    index_number: int | None = None
    production_year: int | None = None
    child_count: int | None = None
    run_time_ticks: int | None = None
    user_data: UserData = UserData()


class ItemPage(Dto):
    items: list[Item]
    total_record_count: int | None = None

    @property
    def total(self) -> int:
        return len(self.items) if self.total_record_count is None else self.total_record_count


class MediaStream(Dto):
    index: int
    type: str
    display_title: str | None = None
    language: str | None = None
    delivery_method: str | None = None
    delivery_url: str | None = None


class MediaSourceInfo(Dto):
    id: str
    container: str | None = None
    supports_direct_play: bool = False
    transcoding_url: str | None = None
    media_streams: list[MediaStream] = []
    default_audio_stream_index: int | None = None
    default_subtitle_stream_index: int | None = None


class PlaybackInfo(Dto):
    media_sources: list[MediaSourceInfo] = []
    play_session_id: str | None = None


class SystemInfo(Dto):
    server_name: str | None = None
    version: str | None = None


_ITEMS = TypeAdapter(list[Item])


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
        self.token = ""  # put in stream URLs; set by login()
        self._user_id = ""
        self._login = asyncio.Lock()

    def _headers(self) -> dict[str, str]:
        auth = (
            f'MediaBrowser Client="Shelter", Device="Shelter hub", DeviceId="{self._device_id}", '
            f'Version="{self._version}"'
        )
        token = f', Token="{self.token}"' if self.token else ""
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
        sent_with = self.token
        response = await self._send(method, path, params=params, json=json, wait=wait)
        if response.status_code == 401:
            async with self._login:
                # Another request may have logged in again already; each login revokes the
                # device's previous token.
                if self.token == sent_with:
                    await self._log_in()
            response = await self._send(method, path, params=params, json=json, wait=wait)
        _check(response)
        return response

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
        self.token, self._user_id = auth.access_token, auth.user.id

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

    async def latest(self, limit: int) -> list[Item]:
        response = await self._request(
            "GET",
            "/Items/Latest",
            params={
                "userId": self._user_id,
                "limit": limit,
                "IncludeItemTypes": PLAYABLE_TYPES,
                "Fields": ITEM_FIELDS,
            },
        )
        return _read(_ITEMS.validate_json, response)

    async def next_up(self, limit: int) -> list[Item]:
        return (await self._get(ItemPage, "/Shows/NextUp", userId=self._user_id, limit=limit)).items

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
        raise OperationFailed(f"Jellyfin sent an unexpected answer: {err}") from err
