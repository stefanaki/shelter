"""Who calls over HTTP: a token from the HttpOnly cookie or an `Authorization: Bearer` header.

Nothing is trusted because it comes from loopback: `tailscale serve` forwards tailnet traffic
from there (§5.5).
"""

from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response
from fastapi.datastructures import Headers

from shelter.auth import Client, PairedClients

COOKIE = "shelter_token"
_TEN_YEARS = 10 * 365 * 24 * 3600


def token_from(headers: Headers, cookies: dict[str, str]) -> str | None:
    authorization = headers.get("authorization", "")
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return cookies.get(COOKIE)


def origin_allowed(headers: Headers, public_url: str | None) -> bool:
    """Refuse cross-site browser requests. Clients that are not browsers send no Origin."""
    origin = headers.get("origin")
    if origin is None:
        return True
    hosts = {headers.get("host"), headers.get("x-forwarded-host")}
    if public_url:
        hosts.add(urlsplit(public_url).netloc)
    return urlsplit(origin).netloc in hosts - {None}


def set_token_cookie(request: Request, response: Response, token: str) -> None:
    secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(
        COOKIE,
        token,
        max_age=_TEN_YEARS,
        httponly=True,
        samesite="strict",
        secure=secure,
        path="/",
    )


class Auth:
    """`client` is the FastAPI dependency for routes that need a paired client."""

    def __init__(self, clients: PairedClients, *, public_url: str | None) -> None:
        self._clients = clients
        self.public_url = public_url

    def check_origin(self, request: Request) -> None:
        if not origin_allowed(request.headers, self.public_url):
            raise HTTPException(403, "cross-origin request refused")

    async def client(self, request: Request) -> Client:
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            self.check_origin(request)
        client = await self._clients.authenticate(token_from(request.headers, request.cookies))
        if client is None:
            raise HTTPException(401, "not paired", headers={"WWW-Authenticate": "Bearer"})
        return client
