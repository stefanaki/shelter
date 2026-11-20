"""`/`, `/tv/`: the built web shell (§5.4). HTML is never cached, so updates reach phones."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# In a checkout, `npm run build` puts the shell next to the hub.
DEFAULT_WEB_DIR = Path(__file__).resolve().parents[4] / "web" / "dist"
_NO_STORE = {"Cache-Control": "no-store"}


def install_shell(app: FastAPI, web_dir: Path) -> None:
    """Serve the shell from `web_dir`, when it is built."""
    built = ("index.html", "tv/index.html", "sw.js")
    if not all((web_dir / name).is_file() for name in built) or not (web_dir / "assets").is_dir():
        return

    @app.get("/tv", include_in_schema=False)
    @app.get("/tv/", include_in_schema=False)
    async def tv_page() -> FileResponse:
        return FileResponse(web_dir / "tv" / "index.html", headers=_NO_STORE)

    @app.get("/", include_in_schema=False)
    async def phone_page() -> FileResponse:
        return FileResponse(web_dir / "index.html", headers=_NO_STORE)

    @app.get("/sw.js", include_in_schema=False)
    async def service_worker() -> FileResponse:
        # At the root, so its scope is the whole shell.
        return FileResponse(web_dir / "sw.js", media_type="text/javascript", headers=_NO_STORE)

    # Hashed file names: the browser may cache them.
    app.mount("/assets", StaticFiles(directory=web_dir / "assets"), name="assets")
