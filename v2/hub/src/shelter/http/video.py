"""`/api/video/<entity>/…`: watching a live picture (§5.7). The registry checks who may watch;
viewers never reach the engine's own API.

- `POST webrtc`: an SDP offer in, the answer out. The media then flows straight between the
  viewer and the engine, encrypted.
- `GET mse` (WebSocket): the engine's MSE protocol relayed both ways, over the hub's own
  origin, where WebRTC cannot get through.
- `GET mjpeg`: the last resort. `GET snapshot.jpg`: one picture.
"""

import asyncio
import contextlib
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from shelter_core import ShelterError, describe_error
from shelter_core.video import Duplex

from shelter.auth import Client, Clients
from shelter.http.auth import Auth, origin_allowed, token_from
from shelter.http.errors import http_status
from shelter.sessions import FORBIDDEN, UNAUTHORIZED
from shelter.video import VideoRegistry

log = logging.getLogger(__name__)

NO_STORE = {"Cache-Control": "no-store"}
MAX_SDP = 64 * 1024
HANDSHAKE_TIMEOUT = 10.0
SEND_TIMEOUT = 10.0  # to the engine's socket on this machine


class WebRtcOffer(BaseModel):
    sdp: str = Field(max_length=MAX_SDP)


class WebRtcAnswer(BaseModel):
    sdp: str


class _Ended(Exception):
    """One side of a relayed socket closed."""


def video_router(video: VideoRegistry, clients: Clients, auth: Auth) -> APIRouter:
    """Errors reach the client through the app's `install_error_handler`."""
    router = APIRouter(prefix="/api/video")

    @router.post("/{entity_id}/webrtc")
    async def webrtc(
        entity_id: str, offer: WebRtcOffer, client: Annotated[Client, Depends(auth.client)]
    ) -> Response:
        answer = await video.webrtc(entity_id, client.role, offer.sdp)
        body = WebRtcAnswer(sdp=answer).model_dump_json()
        return Response(body, media_type="application/json", headers=NO_STORE)

    @router.get("/{entity_id}/mjpeg")
    async def mjpeg(
        entity_id: str, client: Annotated[Client, Depends(auth.client)]
    ) -> StreamingResponse:
        stream = await video.mjpeg(entity_id, client.role)
        return StreamingResponse(stream.chunks, media_type=stream.content_type, headers=NO_STORE)

    @router.get("/{entity_id}/snapshot.jpg")
    async def snapshot(entity_id: str, client: Annotated[Client, Depends(auth.client)]) -> Response:
        jpeg = await video.snapshot(entity_id, client.role)
        return Response(jpeg, media_type="image/jpeg", headers=NO_STORE)

    @router.websocket("/{entity_id}/mse")
    async def mse(ws: WebSocket, entity_id: str) -> None:
        """A refusal closes the socket with 4000 + the HTTP status (4404, 4503)."""
        try:
            async with asyncio.timeout(HANDSHAKE_TIMEOUT):
                # Accepted first, so the client gets the close code and not a bare HTTP 403.
                await ws.accept()
                if not origin_allowed(ws.headers, auth.public_url):
                    await ws.close(FORBIDDEN, "cross-origin socket refused")
                    return
                client = await clients.authenticate(token_from(ws.headers, ws.cookies))
                if client is None:
                    await ws.close(UNAUTHORIZED, "not paired")
                    return
        except TimeoutError:
            await _close(ws, 1011, "the handshake took too long")
            return
        except WebSocketDisconnect:
            return
        try:
            async with video.mse(entity_id, client.role) as engine:
                await _relay(ws, engine)
        except ShelterError as err:
            await _close(ws, 4000 + http_status(err), str(err))
        except Exception as err:
            log.info("mse %s ended: %s", entity_id, describe_error(err))
            await _close(ws, 1011, "the stream ended")
        else:
            await _close(ws, 1000, "")

    return router


async def _relay(ws: WebSocket, engine: Duplex) -> None:
    """Until either side closes."""

    async def up() -> None:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                raise _Ended
            body = message.get("text")
            if body is None:
                body = message.get("bytes")
            if body is not None:
                async with asyncio.timeout(SEND_TIMEOUT):
                    await engine.send(body)

    async def down() -> None:
        async for message in engine:
            if isinstance(message, bytes):
                await ws.send_bytes(message)
            else:
                await ws.send_text(message)
        raise _Ended

    try:
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(up())
            tasks.create_task(down())
    except* _Ended:
        pass


async def _close(ws: WebSocket, code: int, reason: str) -> None:
    # The client may have gone already.
    with contextlib.suppress(Exception):
        await ws.close(code, reason[:120])
