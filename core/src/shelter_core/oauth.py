"""Account logins (§4.7): a setup action starts one, the provider's redirect finishes it.

The redirect carries no token (a cross-site redirect), so the single-use, expiring `state` is
what ties it to a login an owner started. The PKCE verifier, kept by that state, is what ties
it to this hub.
"""

import base64
import hashlib
import secrets
import time
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from html import escape
from urllib.parse import urlencode

from shelter_core.connection import Connection
from shelter_core.errors import InvalidArguments, ShelterError
from shelter_core.routes import RouteRequest, RouteResponse, route_path
from shelter_core.settings import Settings
from shelter_core.values import Value

PENDING_SECONDS = 10 * 60.0
# The plugin exchanges the code with the provider.
FINISH_TIMEOUT = 30.0
MAX_PENDING = 8
# The shell's settings, where the owner started the login.
DONE = "/#/settings"


class OpenUrl(Value):
    """A setup action's result: the shell opens `url` in the browser."""

    url: str


@dataclass(frozen=True, slots=True)
class Pkce:
    """A PKCE pair (RFC 7636, S256): `challenge` goes in the login URL, `verifier` with the
    code."""

    verifier: str
    challenge: str

    @classmethod
    def new(cls) -> "Pkce":
        verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode()).digest()
        return cls(verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode())


@dataclass(frozen=True, slots=True)
class OAuthCode:
    """What the provider's redirect gave, to exchange at its token endpoint."""

    code: str
    verifier: str
    redirect_uri: str


type OAuthFinish = Callable[[OAuthCode], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class _Pending:
    pkce: Pkce
    expires_at: float


class OAuthLogin:
    """An account login by authorization code with PKCE. It serves the redirect on the
    connection's public route `path`, and calls `finish` with the code, which exchanges it
    and keeps the tokens with `save_settings`. Logins in flight live in memory: a restart
    cancels them."""

    def __init__(
        self,
        connection: Connection[Settings],
        *,
        path: str = "oauth",
        finish: OAuthFinish,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._connection = connection
        self._path = path
        self._finish = finish
        self._clock = clock
        self._pending: dict[str, _Pending] = {}
        connection.route(path, self._redirected, public=True, timeout=FINISH_TIMEOUT)

    def start(self, authorize_url: str, *, client_id: str, scopes: Sequence[str] = ()) -> OpenUrl:
        """The provider's login page for the owner to open."""
        redirect_uri = self._redirect_uri()
        now = self._clock()
        self._pending = {s: p for s, p in self._pending.items() if p.expires_at > now}
        while len(self._pending) >= MAX_PENDING:
            del self._pending[next(iter(self._pending))]
        state = secrets.token_urlsafe(24)
        pkce = Pkce.new()
        self._pending[state] = _Pending(pkce, now + PENDING_SECONDS)
        query = {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "state": state,
            "code_challenge": pkce.challenge,
            "code_challenge_method": "S256",
        }
        if scopes:
            query["scope"] = " ".join(scopes)
        return OpenUrl(url=f"{authorize_url}?{urlencode(query)}")

    async def _redirected(self, request: RouteRequest) -> RouteResponse:
        # A person reads the answer in a browser: an error is a page, not JSON.
        try:
            await self._finish(self._code(request.params))
        except ShelterError as err:
            return _failed(str(err))
        return RouteResponse(303, {"location": DONE, "cache-control": "no-store"})

    def _code(self, params: Mapping[str, str]) -> OAuthCode:
        pending = self._pending.pop(params.get("state", ""), None)
        if pending is None or pending.expires_at <= self._clock():
            raise InvalidArguments("this login link expired or was already used; start again")
        if error := params.get("error"):
            raise InvalidArguments(f"the login was refused: {error}")
        code = params.get("code")
        if not code:
            raise InvalidArguments("the provider sent no code")
        return OAuthCode(code, pending.pkce.verifier, self._redirect_uri())

    def _redirect_uri(self) -> str:
        public_url = self._connection.hub.public_url
        # Providers take only https redirects, except to loopback, which a phone cannot use.
        if not public_url or not public_url.startswith("https://"):
            raise InvalidArguments(
                "logging in to an account needs [hub] public_url with https (e.g. tailscale serve)"
            )
        return public_url.rstrip("/") + route_path(self._connection.id, self._path)


def _failed(message: str) -> RouteResponse:
    page = (
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
        "<title>Login failed</title><body style='font-family:sans-serif;padding:2rem'>"
        f"<h1>Login failed</h1><p>{escape(message)}</p><p><a href='{DONE}'>Back</a></p>"
    )
    headers = {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}
    return RouteResponse(400, headers, page.encode())
