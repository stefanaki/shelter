"""The Spotify Web API over HTTP: tokens (PKCE, no client secret) and errors.

Errors come out as the SDK's own, with Spotify's reason, so the person and the agent see why:
refusals (e.g. Development Mode limits) as `InvalidArguments`, a missing item as `NotFound`,
a device Spotify does not see as `ConnectionUnavailable`, no account, rate limits and anything
else as `OperationFailed`.
"""

import asyncio
import time
import urllib.parse
from collections.abc import Awaitable, Callable, Mapping
from typing import Literal

import httpx
from pydantic import BaseModel, JsonValue, ValidationError
from shelter_core import (
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationFailed,
    OperationTimeout,
    describe_error,
)

from shelter_spotify.models import ErrorAnswer, ErrorBody, Token

API = "https://api.spotify.com/v1"
ACCOUNTS = "https://accounts.spotify.com"
SCOPES = (
    "user-read-playback-state user-modify-playback-state user-read-currently-playing "
    "playlist-read-private playlist-read-collaborative user-library-read user-read-recently-played "
    "user-library-modify"
)
TIMEOUT = 10.0
# An access token is refreshed this long before Spotify says it expires.
EXPIRY_MARGIN = 60.0
NO_ACCOUNT = "no Spotify account connected: connect it in Settings"

type Params = Mapping[str, str | int | None]
type Method = Literal["GET", "PUT", "POST", "DELETE"]


def authorize_url(client_id: str, redirect_uri: str, state: str, challenge: str) -> str:
    query = {
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
        "state": state,
        "scope": SCOPES,
    }
    return f"{ACCOUNTS}/authorize?{urllib.parse.urlencode(query)}"


class WebApi:
    """One account's Web API, through the hub's HTTP client. `on_refresh_token` keeps a
    refresh token Spotify hands out (at login, and when it rotates one)."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        client_id: str,
        refresh_token: str | None,
        on_refresh_token: Callable[[str], Awaitable[None]],
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._http = http
        self._client_id = client_id
        self._refresh = refresh_token
        self._on_refresh_token = on_refresh_token
        self._clock = clock
        self._access: str | None = None
        self._expires = 0.0
        self._token_lock = asyncio.Lock()
        self._refused: str | None = None
        self._granted: frozenset[str] | None = None  # None: Spotify has not said yet
        self.rate_limited_until = 0.0

    @property
    def problem(self) -> str | None:
        """Why the API cannot be used, if it cannot: no account, or a revoked login."""
        if self._refresh is not None:
            return None
        return self._refused or NO_ACCOUNT

    @property
    def missing_scopes(self) -> tuple[str, ...]:
        """What the login lacks of `SCOPES`: it was granted before the plugin asked for more."""
        if self._granted is None or self._refresh is None:
            return ()
        return tuple(s for s in SCOPES.split() if s not in self._granted)

    async def log_in(self, code: str, verifier: str, redirect_uri: str) -> None:
        """Exchange an authorization code for the account's tokens."""
        async with self._token_lock:
            await self._token_request(
                {
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "client_id": self._client_id,
                    "code_verifier": verifier,
                }
            )
            self._refused = None

    async def get[M: BaseModel](self, model: type[M], path: str, params: Params | None = None) -> M:
        response = await self._call("GET", path, params, None)
        if response is None:
            raise OperationFailed(f"Spotify sent nothing for {path}")
        return _read(model, response)

    async def find[M: BaseModel](
        self, model: type[M], path: str, params: Params | None = None
    ) -> M | None:
        """As `get`, but None for an empty answer, such as `/me/player` while nothing plays."""
        response = await self._call("GET", path, params, None)
        return None if response is None else _read(model, response)

    async def send(
        self, method: Method, path: str, params: Params | None = None, json: JsonValue = None
    ) -> None:
        """A call whose answer the caller does not read, such as a player command."""
        await self._call(method, path, params, json)

    async def _call(
        self, method: Method, path: str, params: Params | None, json: JsonValue
    ) -> httpx.Response | None:
        """The answer, or None for an empty one (202, 204)."""
        wait = self.rate_limited_until - self._clock()
        if wait > 0:
            raise OperationFailed(f"Spotify asked us to slow down; try again in {wait:.0f} s")
        token = await self._token()
        response = await self._send(method, path, params, json, token)
        if response.status_code == 401:  # expired early or revoked: refresh once
            response = await self._send(method, path, params, json, await self._token(token))
        if response.status_code == 429:
            retry = _seconds(response.headers.get("Retry-After"), 30.0)
            self.rate_limited_until = self._clock() + retry
            raise OperationFailed(f"Spotify asked us to slow down; try again in {retry:.0f} s")
        if response.is_success:
            return None if response.status_code in (202, 204) or not response.content else response
        message = _message(response)
        if response.status_code == 404:
            if "device" in message.casefold():  # e.g. NO_ACTIVE_DEVICE: no app has it open
                raise ConnectionUnavailable(f"Spotify: {message}")
            raise NotFound(f"Spotify: {message}")
        if response.status_code in (400, 403):
            raise InvalidArguments(f"Spotify: {message}")
        raise OperationFailed(f"Spotify {response.status_code}: {message}")

    async def _send(
        self, method: Method, path: str, params: Params | None, json: JsonValue, token: str
    ) -> httpx.Response:
        query = {k: v for k, v in (params or {}).items() if v is not None}
        headers = {"Authorization": f"Bearer {token}"}
        return await self._bounded(
            self._http.request(method, API + path, params=query, json=json, headers=headers)
        )

    async def _token(self, rejected: str | None = None) -> str:
        """A current access token. `rejected` is one the API refused: get a new one."""
        async with self._token_lock:
            stale = self._access is None or self._clock() >= self._expires
            if stale or (rejected is not None and rejected == self._access):
                if self._refresh is None:
                    raise OperationFailed(self.problem or NO_ACCOUNT)
                await self._token_request(
                    {
                        "grant_type": "refresh_token",
                        "refresh_token": self._refresh,
                        "client_id": self._client_id,
                    }
                )
            assert self._access is not None
            return self._access

    async def _token_request(self, form: Mapping[str, str]) -> None:
        response = await self._bounded(self._http.post(f"{ACCOUNTS}/api/token", data=dict(form)))
        if response.status_code in (400, 401):
            error = _message(response)
            if form["grant_type"] == "refresh_token" and _error_code(response) == "invalid_grant":
                # Revoked: the owner connects the account again.
                self._refresh = self._access = None
                self._refused = f"Spotify refused the saved login ({error}): connect it again"
                raise OperationFailed(self._refused)
            raise InvalidArguments(f"Spotify refused the login: {error}")
        if not response.is_success:
            raise OperationFailed(f"Spotify's login service answered {response.status_code}")
        token = _read(Token, response)
        self._access = token.access_token
        self._expires = self._clock() + token.expires_in - EXPIRY_MARGIN
        if token.scope is not None:
            self._granted = frozenset(token.scope.split())
        if token.refresh_token and token.refresh_token != self._refresh:
            self._refresh = token.refresh_token
            await self._on_refresh_token(token.refresh_token)

    async def _bounded(self, call: Awaitable[httpx.Response]) -> httpx.Response:
        try:
            async with asyncio.timeout(TIMEOUT):
                return await call
        except TimeoutError:
            raise OperationTimeout(f"Spotify did not answer in {TIMEOUT:g} s") from None
        except httpx.HTTPError as err:
            raise OperationFailed(f"Spotify cannot be reached: {describe_error(err)}") from err


def _read[M: BaseModel](model: type[M], response: httpx.Response) -> M:
    try:
        return model.model_validate_json(response.content)
    except ValidationError as err:
        raise OperationFailed(f"Spotify sent an unexpected answer: {err}") from err


def _message(response: httpx.Response) -> str:
    try:
        answer = ErrorAnswer.model_validate_json(response.content)
    except ValidationError:
        return response.reason_phrase or f"HTTP {response.status_code}"
    error = answer.error
    if isinstance(error, ErrorBody):
        message = error.message or response.reason_phrase or f"HTTP {response.status_code}"
        return f"{message} ({error.reason})" if error.reason else message
    return (
        answer.error_description
        or error
        or response.reason_phrase
        or f"HTTP {response.status_code}"
    )


def _error_code(response: httpx.Response) -> str | None:
    """The accounts service's error code, such as `invalid_grant`."""
    try:
        error = ErrorAnswer.model_validate_json(response.content).error
    except ValidationError:
        return None
    return error if isinstance(error, str) else None


def _seconds(value: str | None, default: float) -> float:
    try:
        return float(value) if value is not None else default
    except ValueError:
        return default
