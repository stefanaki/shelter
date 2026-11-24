"""`/c/<connection>/<path>`: the connections' routes (§4.5). GET only: anything with a body is
an operation."""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from urllib.parse import unquote

import anyio
from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse
from shelter_core import RouteResponse, ShelterError, describe_error
from starlette.types import Receive, Scope, Send

from shelter.http.auth import Auth
from shelter.routes import Routes

log = logging.getLogger(__name__)

PREFIX = "/c"
# A handler gets the request's headers without the client's credentials.
_CREDENTIALS = frozenset({"authorization", "cookie"})
# A browser must not take a route's bytes for another type than the one it says.
_NOSNIFF = "x-content-type-options"

type Close = Callable[[], Awaitable[None]]


def connection_routes_router(routes: Routes, auth: Auth) -> APIRouter:
    """Errors reach the client through the app's `install_error_handler`."""
    router = APIRouter(prefix=PREFIX)

    @router.get("/{connection}/{path:path}", include_in_schema=False)
    async def serve(request: Request) -> Response:
        connection, segments = _segments(request)
        try:
            found = routes.find(connection, segments)
        except ShelterError:
            # A caller who is not paired learns nothing of the connection's routes.
            await auth.client(request)
            raise
        caller = None if found.public else (await auth.client(request)).caller()
        headers = {k: v for k, v in request.headers.items() if k not in _CREDENTIALS}
        query = request.scope["query_string"].decode("latin-1")
        reply = await routes.serve(found, caller, query=query, headers=headers)
        try:
            return _response(reply, found.route.timeout)
        except Exception:
            await _closed(reply.close, found.route.timeout)
            raise

    return router


def _segments(request: Request) -> tuple[str, list[str]]:
    """The connection id and the path's segments after it, each decoded on its own, so an
    encoded `/` stays inside its segment."""
    raw: bytes = request.scope.get("raw_path") or request.scope["path"].encode()
    _, _, connection, *rest = (unquote(part) for part in raw.decode("latin-1").split("/"))
    return connection, rest


def _response(reply: RouteResponse, timeout: float) -> Response:
    headers = dict(reply.headers)
    if not any(name.lower() == _NOSNIFF for name in headers):
        headers[_NOSNIFF] = "nosniff"
    if isinstance(reply.body, bytes):
        return _BytesReply(reply.body, reply.status, headers, reply.close, timeout)
    return _StreamedReply(reply.body, reply.status, headers, reply.close, timeout)


class _BytesReply(Response):
    def __init__(
        self,
        body: bytes,
        status: int,
        headers: dict[str, str],
        close: Close | None,
        timeout: float,
    ) -> None:
        super().__init__(body, status, headers)
        self._close = close
        self._timeout = timeout

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await _closed(self._close, self._timeout)


class _StreamedReply(StreamingResponse):
    """Starlette stops sending when the client disconnects."""

    def __init__(
        self,
        body: AsyncIterator[bytes],
        status: int,
        headers: dict[str, str],
        close: Close | None,
        timeout: float,
    ) -> None:
        super().__init__(body, status, headers)
        self._close = close
        self._timeout = timeout

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await _closed(self._close, self._timeout)


async def _closed(close: Close | None, seconds: float) -> None:
    """Run the response's `close` once it has ended, also when a cancelled request ended it.
    A failure is logged: the response is over."""
    if close is None:
        return
    with anyio.CancelScope(shield=True):
        try:
            async with asyncio.timeout(seconds):
                await close()
        except Exception as err:
            log.warning("closing a route's response failed: %s", describe_error(err))
