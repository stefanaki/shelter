"""`/api/ws`: the one WebSocket a client keeps open (§5.4)."""

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from shelter.auth import PairedClients
from shelter.http.auth import Auth, origin_allowed, token_from
from shelter.sessions import FORBIDDEN, UNAUTHORIZED, Sessions

HANDSHAKE_TIMEOUT = 10.0


def ws_router(sessions: Sessions, clients: PairedClients, auth: Auth) -> APIRouter:
    router = APIRouter()

    @router.websocket("/api/ws")
    async def websocket(ws: WebSocket) -> None:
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
        except (TimeoutError, WebSocketDisconnect):
            return
        await sessions.serve(ws, client)

    return router
