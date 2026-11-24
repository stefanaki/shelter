"""The hub's FastAPI app. Its lifespan runs the hub and the admin socket."""

import asyncio
import logging
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from shelter.admin_socket import AdminServer, admin_app, claim
from shelter.http import DEFAULT_TV_DIR, DEFAULT_WEB_DIR, install_http, ws_router
from shelter.hub import Hub

log = logging.getLogger(__name__)


def create_app(
    hub: Hub,
    *,
    web_dir: Path = DEFAULT_WEB_DIR,
    tv_dir: Path = DEFAULT_TV_DIR,
    on_failure: Callable[[], None] | None = None,
) -> FastAPI:
    """`on_failure` is called when the hub fails after it started. The server must then
    stop: uvicorn would keep serving HTTP without a kernel."""

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        started = False
        try:
            # First: a second hub must not touch the database the first one runs on.
            with claim(hub.paths) as sock:
                admin = AdminServer(admin_app(hub.supervisor.operations), sock)
                async with hub.running(), asyncio.TaskGroup() as tasks:
                    tasks.create_task(admin.run())
                    started = True
                    try:
                        yield
                    finally:
                        admin.stop()
        except Exception:
            if started and on_failure is not None:
                log.error("the hub failed; stopping the server")
                on_failure()
            raise

    app = FastAPI(
        title="Shelter", lifespan=lifespan, openapi_url=None, docs_url=None, redoc_url=None
    )
    auth = install_http(
        app,
        pairing=hub.pairing,
        clients=hub.clients,
        routes=hub.supervisor.routes,
        uis=hub.supervisor.uis,
        public_url=hub.config.hub.public_url,
        web_dir=web_dir,
        tv_dir=tv_dir,
    )
    app.include_router(ws_router(hub.sessions, hub.clients, auth))
    return app
