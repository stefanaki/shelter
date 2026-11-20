"""`GET /api/media/<source>/image/<ref>`: artwork bytes for `<img>` (§5.4)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from shelter.auth import Client
from shelter.http.auth import Auth
from shelter.media import MediaImages

# A ref names one version of an image (Jellyfin's tag), so a browser may keep it. The type
# was checked: the browser must not guess another.
_HEADERS = {"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}


def media_router(images: MediaImages, auth: Auth) -> APIRouter:
    """Errors reach the client through the app's `install_error_handler`."""
    router = APIRouter(prefix="/api/media")

    @router.get("/{source}/image/{ref:path}")
    async def media_image(
        source: str,
        ref: str,
        client: Annotated[Client, Depends(auth.client)],
        w: Annotated[int | None, Query(ge=16, le=4096)] = None,
    ) -> Response:
        image = await images.image(source, ref, w, client.role)
        return Response(image.data, media_type=image.content_type, headers=_HEADERS)

    return router
