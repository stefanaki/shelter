"""Spotify: an account's library as a `media_source` entity. Log in to the account, then
browse its playlists, albums and liked songs, search, and show the artwork."""

import asyncio
from collections.abc import Mapping

import httpx
from pydantic import Field
from shelter_core import (
    Connection,
    InvalidArguments,
    NotFound,
    OAuth,
    OperationFailed,
    OperationTimeout,
    Pkce,
    Plugin,
    Ref,
    Scope,
    Secret,
    Settings,
    ShelterError,
    describe_error,
    media,
)
from shelter_core.media import (
    Cursor,
    Image,
    ItemId,
    MediaPage,
    MediaSource,
    SearchText,
    offset_cursor,
    split_item_id,
)

from shelter_spotify.items import IMAGE_REF
from shelter_spotify.library import Library
from shelter_spotify.webapi import WebApi, authorize_url

LOCAL_ID = "library"
# Asks whose account it is until it knows; after that a run asks nothing.
ACCOUNT_SECONDS = 60.0
IMAGES = "https://i.scdn.co/image"
IMAGE_TIMEOUT = 10.0
# Logins started and not finished; the hub forgets a login after 10 minutes anyway.
MAX_LOGINS = 8


class SpotifySettings(Settings):
    client_id: str = Field(
        min_length=1, max_length=100, description="Your Spotify developer app's client id"
    )
    refresh_token: Secret[str] | None = Field(
        default=None, description="Set by connecting the account"
    )
    name: str = Field(default="Spotify", min_length=1, max_length=64, description="Shown in the UI")


class Spotify(Connection[SpotifySettings], media.Source, OAuth):
    def __init__(self, scope: Scope, settings: SpotifySettings) -> None:
        super().__init__(scope, settings)
        token = settings.refresh_token.get_secret_value() if settings.refresh_token else None
        self.api = WebApi(self.http, settings.client_id, token, self._keep_refresh_token)
        self._source = f"{self.id}.{LOCAL_ID}"
        self.library = Library(self.api, self._source, settings.name)
        self._logins: dict[str, Pkce] = {}

    async def start(self) -> None:
        # Starts without an account: the owner connects one on the running connection.
        self.entities.add(
            LOCAL_ID,
            MediaSource,
            self.settings.name,
            capabilities=("browse", "search"),
            guests=True,
        ).set(MediaSource())
        self.every(ACCOUNT_SECONDS, self._account)

    async def health(self) -> str | None:
        return self.api.problem

    async def _account(self, *, again: bool = False) -> None:
        """Show which account the library is; a revoked login shows in health."""
        if self.api.problem is not None:
            return
        me = await self.library.me(again=again)
        self.entities[LOCAL_ID].set(MediaSource(server=me.display_name or me.id))

    async def _keep_refresh_token(self, token: str) -> None:
        await self.save_settings(refresh_token=token)

    # -- the account --

    async def oauth_start(self, redirect_uri: str, state: str) -> str:
        while len(self._logins) >= MAX_LOGINS:
            del self._logins[next(iter(self._logins))]
        pkce = self._logins[state] = Pkce.new()
        return authorize_url(self.settings.client_id, redirect_uri, state, pkce.challenge)

    async def oauth_finish(self, redirect_uri: str, params: Mapping[str, str]) -> None:
        pkce = self._logins.pop(params.get("state", ""), None)
        if error := params.get("error"):
            raise InvalidArguments(f"Spotify: {error}")
        if pkce is None:
            raise InvalidArguments("this connection did not start that login; start again")
        code = params.get("code")
        if not code:
            raise InvalidArguments("Spotify sent no code")
        await self.api.log_in(code, pkce.verifier, redirect_uri)
        try:
            await self._account(again=True)
        except ShelterError as err:
            # The login worked; the account job shows the name later.
            self.log.warning("reading the account after its login: %s", err)

    # -- browse and search --

    def _native(self, source: Ref[MediaSource], item: str) -> str:
        source_id, native = split_item_id(item)
        if source_id != source.id:
            raise InvalidArguments(f"{item} is not from {source.id}")
        return native

    async def browse(
        self, source: Ref[MediaSource], node: ItemId | None = None, cursor: Cursor | None = None
    ) -> MediaPage:
        if node is None:
            return self.library.root()
        return await self.library.browse(self._native(source, node), node, offset_cursor(cursor))

    async def search(
        self, source: Ref[MediaSource], query: SearchText, cursor: Cursor | None = None
    ) -> MediaPage:
        return await self.library.search(query, offset_cursor(cursor))

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        # Spotify has a few fixed sizes; the items name the one near a cover's.
        if not IMAGE_REF.match(ref):
            raise NotFound(f"no image {ref!r}")
        try:
            async with asyncio.timeout(IMAGE_TIMEOUT):
                response = await self.http.get(f"{IMAGES}/{ref}")
        except TimeoutError:
            raise OperationTimeout(
                f"Spotify's images did not answer in {IMAGE_TIMEOUT:g} s"
            ) from None
        except httpx.HTTPError as err:
            raise OperationFailed(
                f"Spotify's images cannot be reached: {describe_error(err)}"
            ) from err
        if response.status_code == 404:
            raise NotFound(f"no image {ref!r}")
        if not response.is_success:
            raise OperationFailed(f"Spotify's images answered {response.status_code}")
        content_type = response.headers.get("content-type", "image/jpeg").split(";")[0].strip()
        return Image(response.content, content_type)


PLUGIN = Plugin(
    "spotify",
    "Spotify",
    Spotify,
    guidance=(
        "Music. Playlists the person only follows show, but their tracks can't be listed. "
        "Search returns at most 10 results per type."
    ),
)
