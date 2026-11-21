"""`/`, `/sw.js`, `/sdk/v1/*`, the brand icons: the built web shell; `/tv/`: the built TV app
(§5.4). HTML is never cached, so updates reach phones and the TV."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from shelter_core import NotFound

from shelter.uis import SDK_MAJOR

# In a checkout, `npm run build` puts the shell and the TV app next to the hub.
_REPO = Path(__file__).resolve().parents[4]
DEFAULT_WEB_DIR = _REPO / "web" / "dist"
DEFAULT_TV_DIR = _REPO / "webos" / "app" / "dist"
_NO_STORE = {"Cache-Control": "no-store"}
# Plugin UIs import these by a fixed name, so the browser asks again each time.
_REVALIDATE = {"Cache-Control": "no-cache"}
# The brand and the web app manifest, rendered at build time (docs/ui.md §8.4).
_BRAND = {
    "brand.svg": "image/svg+xml",
    "icon-192.png": "image/png",
    "icon-512.png": "image/png",
    "icon-maskable-512.png": "image/png",
    "apple-touch-icon.png": "image/png",
    "manifest.webmanifest": "application/manifest+json",
}


def install_shell(app: FastAPI, web_dir: Path) -> None:
    """Serve the shell from `web_dir`, when it is built."""
    built = ("index.html", "sw.js")
    if not all((web_dir / name).is_file() for name in built) or not (web_dir / "assets").is_dir():
        return

    @app.get("/", include_in_schema=False)
    async def phone_page() -> FileResponse:
        return FileResponse(web_dir / "index.html", headers=_NO_STORE)

    @app.get("/sw.js", include_in_schema=False)
    async def service_worker() -> FileResponse:
        # At the root, so its scope is the whole shell.
        return FileResponse(web_dir / "sw.js", media_type="text/javascript", headers=_NO_STORE)

    for name, media_type in _BRAND.items():
        if (web_dir / name).is_file():
            _serve_brand(app, web_dir / name, media_type)

    # Hashed file names: the browser may cache them.
    app.mount("/assets", StaticFiles(directory=web_dir / "assets"), name="assets")

    # What built plugin UIs import React, the focus manager and the SDK from.
    sdk_dir = web_dir / "sdk" / f"v{SDK_MAJOR}"

    @app.get(f"/sdk/v{SDK_MAJOR}/{{name}}", include_in_schema=False)
    async def sdk_module(name: str) -> FileResponse:
        path = sdk_dir / name
        if "/" in name or not name.endswith(".js") or not path.is_file():
            raise NotFound(f"no SDK module {name!r}")
        return FileResponse(path, media_type="text/javascript", headers=_REVALIDATE)


def install_tv(app: FastAPI, tv_dir: Path) -> None:
    """Serve the TV app from `tv_dir` at `/tv/`, the page the webOS launcher opens, when it
    is built."""
    if not (tv_dir / "index.html").is_file() or not (tv_dir / "assets").is_dir():
        return

    @app.get("/tv", include_in_schema=False)
    @app.get("/tv/", include_in_schema=False)
    async def tv_page() -> FileResponse:
        return FileResponse(tv_dir / "index.html", headers=_NO_STORE)

    # Hashed file names: the browser may cache them.
    app.mount("/tv/assets", StaticFiles(directory=tv_dir / "assets"), name="tv-assets")


def _serve_brand(app: FastAPI, path: Path, media_type: str) -> None:
    @app.get(f"/{path.name}", include_in_schema=False)
    async def brand_file() -> FileResponse:
        return FileResponse(path, media_type=media_type, headers=_REVALIDATE)
