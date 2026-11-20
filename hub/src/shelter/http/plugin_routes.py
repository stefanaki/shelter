"""`/api/<plugin>/…`: single plugins' own routes (§4.7)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from shelter_core import InvalidArguments, RouteCaller

from shelter.auth import Client
from shelter.http.auth import Auth
from shelter.routes import PluginRoutes

MAX_BODY = 64 * 1024
NO_STORE = {"Cache-Control": "no-store"}


def plugin_routes_router(routes: PluginRoutes, auth: Auth) -> APIRouter:
    """Errors reach the client through the app's `install_error_handler`."""
    router = APIRouter(prefix="/api")

    @router.get("/{plugin}/{path:path}")
    async def get(
        plugin: str, path: str, client: Annotated[Client, Depends(auth.client)]
    ) -> Response:
        reply = await routes.call(plugin, "GET", path, _caller(client), b"")
        return _response(reply)

    @router.post("/{plugin}/{path:path}")
    async def post(
        plugin: str,
        path: str,
        request: Request,
        client: Annotated[Client, Depends(auth.client)],
    ) -> Response:
        body = await _read(request)
        reply = await routes.call(plugin, "POST", path, _caller(client), body)
        return _response(reply)

    return router


async def _read(request: Request) -> bytes:
    """The body, refused once it passes `MAX_BODY`, so a large one is never held whole."""
    too_large = InvalidArguments(f"the body is over {MAX_BODY} bytes")
    if int(request.headers.get("content-length") or 0) > MAX_BODY:
        raise too_large
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY:
            raise too_large
    return bytes(body)


def _caller(client: Client) -> RouteCaller:
    return RouteCaller(client.id, client.name, client.role)


def _response(reply: BaseModel | None) -> Response:
    if reply is None:
        return Response(status_code=204, headers=NO_STORE)
    return Response(reply.model_dump_json(), media_type="application/json", headers=NO_STORE)
