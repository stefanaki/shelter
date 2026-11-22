"""`GET /api/media/<source>/image/<ref>`: artwork bytes for `<img>`, and
`GET /api/media/<source>/stream/<path>`: a stream's bytes for `<video>` (§5.4)."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import StreamingResponse
from shelter_core.media import Relayed
from starlette.types import Receive, Scope, Send

from shelter.auth import Client
from shelter.http.auth import Auth
from shelter.media import Media

# A ref names one version of an image (Jellyfin's tag), so a browser may keep it. The type
# was checked: the browser must not guess another.
_HEADERS = {"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}
# What says which bytes the player wants; never its token or cookies.
_ASKED = frozenset({"range", "if-range", "accept"})


class _RelayResponse(StreamingResponse):
    """Closes the source's response however the body ends: a background task would not run
    when the player goes."""

    def __init__(self, relayed: Relayed) -> None:
        super().__init__(relayed.body, status_code=relayed.status, headers=relayed.headers)
        self._close = relayed.close

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            await asyncio.shield(self._close())


def media_router(media: Media, auth: Auth) -> APIRouter:
    """Errors reach the client through the app's `install_error_handler`."""
    router = APIRouter(prefix="/api/media")

    @router.get("/{source}/image/{ref:path}")
    async def media_image(
        source: str,
        ref: str,
        client: Annotated[Client, Depends(auth.client)],
        w: Annotated[int | None, Query(ge=16, le=4096)] = None,
    ) -> Response:
        image = await media.image(source, ref, w, client.role)
        return Response(image.data, media_type=image.content_type, headers=_HEADERS)

    @router.get("/{source}/stream/{path:path}")
    async def media_stream(
        source: str, path: str, request: Request, client: Annotated[Client, Depends(auth.client)]
    ) -> Response:
        asked = {k: v for k, v in request.headers.items() if k in _ASKED}
        relayed = await media.relay(source, path, request.url.query, asked, client.role)
        return _RelayResponse(relayed)

    return router
