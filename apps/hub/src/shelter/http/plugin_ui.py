"""`/plugins/<plugin>/ui/*`: the files of each plugin's built UI (V15)."""

from fastapi import APIRouter
from fastapi.responses import FileResponse

from shelter.uis import PluginUis

# The names carry a content hash: a new build has new names.
_FOREVER = {"Cache-Control": "public, max-age=31536000, immutable"}
_MEDIA_TYPES = {".js": "text/javascript", ".css": "text/css"}


def plugin_ui_router(uis: PluginUis) -> APIRouter:
    router = APIRouter()

    @router.get("/plugins/{plugin}/ui/{name}", include_in_schema=False)
    async def plugin_ui_file(plugin: str, name: str) -> FileResponse:
        path = uis.file(plugin, name)
        return FileResponse(path, headers=_FOREVER, media_type=_MEDIA_TYPES.get(path.suffix))

    return router
