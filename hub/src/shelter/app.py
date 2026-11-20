"""The hub's FastAPI app. Its lifespan runs the hub and the admin socket."""

import asyncio
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from shelter.admin import AdminServer, admin_app, claim
from shelter.http import (
    DEFAULT_WEB_DIR,
    Auth,
    install_error_handler,
    install_shell,
    media_router,
    oauth_router,
    pairing_router,
    plugin_routes_router,
    plugin_ui_router,
    video_router,
    ws_router,
)
from shelter.hub import Hub


def create_app(hub: Hub, *, web_dir: Path = DEFAULT_WEB_DIR) -> FastAPI:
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
    app.include_router(plugin_ui_router(hub.uis))
    app.include_router(media_router(hub.media, auth))
    app.include_router(video_router(hub.video, hub.clients, auth))
    app.include_router(oauth_router(hub.logins))
    # Last under /api/: it takes any /api/<plugin>/… the kernel's routes did not.
    app.include_router(plugin_routes_router(hub.routes, auth))
    install_shell(app, web_dir)
    return app
