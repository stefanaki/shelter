"""The built web shell, served by the hub: HTML never cached, hashed assets forever."""

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from shelter.http import install_error_handler, install_shell

HUB = "http://hub.local"


@pytest.fixture
def built(tmp_path: Path) -> Path:
    web = tmp_path / "dist"
    (web / "tv").mkdir(parents=True)
    (web / "assets").mkdir()
    (web / "index.html").write_text("<p>phone</p>")
    (web / "tv" / "index.html").write_text("<p>tv</p>")
    (web / "sw.js").write_text("self.skipWaiting()")
    (web / "assets" / "app-1a2b.js").write_text("console.log(1)")
    return web


async def client_for(web: Path) -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()
    install_error_handler(app)
    install_shell(app, web)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url=HUB) as http:
        yield http


@pytest.fixture
async def http(built: Path) -> AsyncIterator[httpx.AsyncClient]:
    async for http in client_for(built):
        yield http


async def test_the_phone_and_tv_pages_are_served_and_never_cached(
    http: httpx.AsyncClient,
) -> None:
    phone = await http.get("/")
    assert phone.text == "<p>phone</p>"
    assert phone.headers["cache-control"] == "no-store"
    for path in ("/tv", "/tv/"):
        tv = await http.get(path)
        assert tv.text == "<p>tv</p>"
        assert tv.headers["cache-control"] == "no-store"


async def test_the_service_worker_is_served_from_the_root(http: httpx.AsyncClient) -> None:
    worker = await http.get("/sw.js")
    assert worker.headers["content-type"].startswith("text/javascript")
    assert worker.headers["cache-control"] == "no-store"


async def test_hashed_assets_are_served(http: httpx.AsyncClient) -> None:
    asset = await http.get("/assets/app-1a2b.js")
    assert asset.text == "console.log(1)"
    assert (await http.get("/assets/missing.js")).status_code == 404


async def test_an_unbuilt_shell_serves_nothing(tmp_path: Path) -> None:
    async for http in client_for(tmp_path / "missing"):
        assert (await http.get("/")).status_code == 404


async def test_the_sdk_modules_plugin_uis_import_are_served(built: Path) -> None:
    (built / "sdk" / "v1").mkdir(parents=True)
    (built / "sdk" / "v1" / "react.js").write_text("export default window.__shelter.react")
    async for http in client_for(built):
        react = await http.get("/sdk/v1/react.js")
        assert react.text == "export default window.__shelter.react"
        assert react.headers["content-type"].startswith("text/javascript")
        assert react.headers["cache-control"] == "no-cache"
        assert (await http.get("/sdk/v1/vue.js")).status_code == 404
        assert (await http.get("/sdk/v1/react.css")).status_code == 404


async def test_the_brand_icons_and_the_manifest_are_served(built: Path) -> None:
    (built / "brand.svg").write_text("<svg/>")
    (built / "icon-192.png").write_bytes(b"png")
    (built / "icon-maskable-512.png").write_bytes(b"mask")
    (built / "manifest.webmanifest").write_text("{}")
    async for http in client_for(built):
        svg = await http.get("/brand.svg")
        assert svg.headers["content-type"].startswith("image/svg+xml")
        assert svg.headers["cache-control"] == "no-cache"
        assert (await http.get("/icon-192.png")).content == b"png"
        assert (await http.get("/icon-maskable-512.png")).content == b"mask"
        manifest = await http.get("/manifest.webmanifest")
        assert manifest.headers["content-type"].startswith("application/manifest+json")
        assert (await http.get("/icon-512.png")).status_code == 404  # not built
