"""The hub's HTTP routes on a running supervisor, for the kernel's tests: in process through
httpx's ASGI transport, or on a real socket where a test needs one."""

import asyncio
import socket
import time
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI
from shelter.auth import Pairing
from shelter.http import install_http
from shelter_core import Role
from supervision import WAIT, Kernel

HUB = "http://hub.local"


def hub_app(
    kernel: Kernel,
    *,
    pairing: Pairing | None = None,
    public_url: str | None = None,
    web_dir: Path | None = None,
) -> FastAPI:
    app = FastAPI()
    unbuilt = Path("/nonexistent")
    install_http(
        app,
        pairing=pairing or Pairing(time.time),
        clients=kernel.clients,
        routes=kernel.supervisor.routes,
        uis=kernel.supervisor.uis,
        public_url=public_url,
        web_dir=web_dir or unbuilt,
        tv_dir=unbuilt,
    )
    return app


@asynccontextmanager
async def http_client(app: FastAPI, base_url: str = HUB) -> AsyncGenerator[httpx.AsyncClient]:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url=base_url) as http:
        yield http


@asynccontextmanager
async def served(app: FastAPI) -> AsyncGenerator[str]:
    """`app` on a free port of loopback until the block exits; yields its base URL."""
    server = uvicorn.Server(uvicorn.Config(app, log_config=None))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        serving = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(WAIT):
                while not server.started:  # noqa: ASYNC110
                    await asyncio.sleep(0.01)
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            # On the deadline, awaiting the task cancels it.
            async with asyncio.timeout(WAIT):
                await serving


async def bearer(kernel: Kernel, role: Role = "owner", name: str = "") -> dict[str, str]:
    """The header of a newly paired client."""
    _, token = await kernel.clients.create(name or f"{role} phone", role)
    return {"Authorization": f"Bearer {token}"}
