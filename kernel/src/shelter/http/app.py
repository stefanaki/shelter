"""The hub's HTTP routes on one app."""

from pathlib import Path

from fastapi import FastAPI

from shelter.auth import PairedClients, Pairing
from shelter.http.auth import Auth
from shelter.http.errors import install_error_handler
from shelter.http.pairing import pairing_router
from shelter.http.plugin_ui import plugin_ui_router
from shelter.http.routes import connection_routes_router
from shelter.http.shell import DEFAULT_TV_DIR, DEFAULT_WEB_DIR, install_shell, install_tv
from shelter.routes import Routes
from shelter.uis import PluginUis


def install_http(
    app: FastAPI,
    *,
    pairing: Pairing,
    clients: PairedClients,
    routes: Routes,
    uis: PluginUis,
    public_url: str | None,
    web_dir: Path = DEFAULT_WEB_DIR,
    tv_dir: Path = DEFAULT_TV_DIR,
) -> Auth:
    """Pairing, the connections' routes and the static files. Returns the `Auth` that the
    WebSocket endpoint checks its clients with too."""
    install_error_handler(app)
    auth = Auth(clients, public_url=public_url)
    app.include_router(pairing_router(pairing, clients, auth))
    app.include_router(connection_routes_router(routes, auth))
    app.include_router(plugin_ui_router(uis))
    install_shell(app, web_dir)
    install_tv(app, tv_dir)
    return auth
