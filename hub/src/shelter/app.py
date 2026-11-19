"""The hub's FastAPI app. Its lifespan runs the hub and the admin socket."""

import asyncio
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from shelter.admin import AdminServer, admin_app, claim
from shelter.http import Auth, install_error_handler, pairing_router, ws_router
from shelter.hub import Hub


def create_app(hub: Hub) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        # First: a second hub must not touch the database the first one runs on.
        with claim(hub.paths) as sock:
            admin = AdminServer(admin_app(hub.pairing, hub.clients), sock)
            async with hub.running(), asyncio.TaskGroup() as tasks:
                tasks.create_task(admin.run())
                try:
                    yield
                finally:
                    admin.stop()

    app = FastAPI(
        title="Shelter", lifespan=lifespan, openapi_url=None, docs_url=None, redoc_url=None
    )
    install_error_handler(app)
    auth = Auth(hub.clients, public_url=hub.config.hub.public_url)
    app.include_router(pairing_router(hub.pairing, hub.clients, auth))
    app.include_router(ws_router(hub.sessions, hub.clients, auth))
    return app
