"""The assembled hub and its app, for the kernel's tests: real parts on temporary directories,
with no plugin UI, no built shell and no user manager."""

from collections.abc import AsyncGenerator, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

import httpx
from fastapi import FastAPI
from hub_http import served
from shelter.app import create_app
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter.processes import ProcessRunner
from shelter_core import Plugin, Role
from websockets.asyncio.client import ClientConnection, connect

UNBUILT = Path("/nonexistent")


def hub_paths(tmp_path: Path) -> Paths:
    return Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")


def make_hub(
    paths: Paths,
    plugins: Sequence[Plugin] = (),
    *,
    config: Config | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
    runner: ProcessRunner | None = None,
) -> Hub:
    return Hub(
        config=config or Config(),
        paths=paths,
        plugins=plugins,
        locate_ui=lambda _: None,
        transport=transport,
        runner=runner,
    )


def app_of(hub: Hub, *, on_failure: Callable[[], None] | None = None) -> FastAPI:
    return create_app(hub, web_dir=UNBUILT, tv_dir=UNBUILT, on_failure=on_failure)


@dataclass(frozen=True, slots=True)
class ServedHub:
    hub: Hub
    base_url: str

    async def connect(self, role: Role = "owner") -> ClientConnection:
        """A newly paired client's socket."""
        _, token = await self.hub.clients.create(f"{role} phone", role)
        url = self.base_url.replace("http://", "ws://") + "/api/ws"
        return await connect(url, additional_headers={"Authorization": f"Bearer {token}"})


@asynccontextmanager
async def serve_hub(tmp_path: Path, plugins: Sequence[Plugin] = ()) -> AsyncGenerator[ServedHub]:
    """The hub's app on a free port of loopback, with its admin socket, until the block exits."""
    hub = make_hub(hub_paths(tmp_path), plugins)
    async with served(app_of(hub)) as base_url:
        yield ServedHub(hub, base_url)


@asynccontextmanager
async def admin_client(paths: Paths) -> AsyncGenerator[httpx.AsyncClient]:
    transport = httpx.AsyncHTTPTransport(uds=str(paths.admin_socket))
    async with httpx.AsyncClient(transport=transport, base_url="http://hub") as client:
        yield client
