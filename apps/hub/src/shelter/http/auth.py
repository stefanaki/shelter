from collections.abc import Mapping
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response

from shelter.auth import Client, PairedClients

COOKIE = "shelter_token"
_TEN_YEARS = 10 * 365 * 24 * 3600
_LOOPBACK = frozenset({"127.0.0.1", "::1", "localhost"})


def token_from(headers: Mapping[str, str], cookies: Mapping[str, str]) -> str | None:
    authorization = headers.get("authorization", "")
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return cookies.get(COOKIE)


def _http_scheme(scheme: str | None) -> str | None:
    if scheme in ("http", "ws"):
        return "http"
    if scheme in ("https", "wss"):
        return "https"
    return None


def is_loopback(peer: str | None) -> bool:
    """Whether `peer`, the address the connection itself came from, is this machine. Only a
    proxy here is believed about whom it forwards for: the server does not rewrite the peer
    from forwarded headers first (`shelter.app.server_config`)."""
    return peer in _LOOPBACK


def client_address(peer: str | None, headers: Mapping[str, str]) -> str | None:
    """The client's address: whom a proxy on this machine says it forwards for, else the
    peer's own."""
    forwarded = headers.get("x-forwarded-for")
    if not is_loopback(peer) or not forwarded:
        return peer
    # The last entry is the one our proxy saw; those before it are the client's claim.
    return forwarded.rsplit(",", 1)[-1].strip() or peer


def origin_allowed(
    headers: Mapping[str, str],
    public_url: str | None,
    *,
    scheme: str | None = None,
    trust_forwarded: bool = False,
) -> bool:
    """Refuse cross-site browser requests. Clients that are not browsers send no Origin."""
    origin = headers.get("origin")
    if origin is None:
        return True
    parsed = urlsplit(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    allowed: set[tuple[str, str]] = set()
    req_scheme = _http_scheme(scheme)
    if host := headers.get("host"):
        if req_scheme is None:
            allowed.add(("http", host))
            allowed.add(("https", host))
        else:
            allowed.add((req_scheme, host))
    if public_url:
        pub = urlsplit(public_url)
        if pub.scheme in ("http", "https") and pub.netloc:
            allowed.add((pub.scheme, pub.netloc))
    if trust_forwarded:
        fwd_proto = headers.get("x-forwarded-proto")
        proto = fwd_proto if fwd_proto in ("http", "https") else req_scheme
        fwd_host = headers.get("x-forwarded-host") or headers.get("host")
        if fwd_host:
            if proto is None:
                allowed.add(("http", fwd_host))
                allowed.add(("https", fwd_host))
            else:
                allowed.add((proto, fwd_host))
    return (parsed.scheme, parsed.netloc) in allowed


def set_token_cookie(request: Request, response: Response, token: str) -> None:
    peer = None if request.client is None else request.client.host
    secure = request.url.scheme == "https" or (
        is_loopback(peer) and request.headers.get("x-forwarded-proto") == "https"
    )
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
    def __init__(self, clients: PairedClients, *, public_url: str | None) -> None:
        self._clients = clients
        self.public_url = public_url

    def check_origin(self, request: Request) -> None:
        peer = None if request.client is None else request.client.host
        if not origin_allowed(
            request.headers,
            self.public_url,
            scheme=request.url.scheme,
            trust_forwarded=is_loopback(peer),
        ):
            raise HTTPException(403, "cross-origin request refused")

    async def client(self, request: Request) -> Client:
        """The paired client that sent `request` from the hub's own origin."""
        self.check_origin(request)
        client = await self._clients.authenticate(token_from(request.headers, request.cookies))
        if client is None:
            raise HTTPException(401, "not paired", headers={"WWW-Authenticate": "Bearer"})
        return client
