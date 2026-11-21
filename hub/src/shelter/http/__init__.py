"""The hub's HTTP side: only what is not JSON over the socket (D12)."""

from shelter.http.auth import Auth
from shelter.http.errors import install_error_handler
from shelter.http.media import media_router
from shelter.http.oauth import oauth_router
from shelter.http.pairing import pairing_router
from shelter.http.plugin_routes import plugin_routes_router
from shelter.http.plugin_ui import plugin_ui_router
from shelter.http.shell import DEFAULT_TV_DIR, DEFAULT_WEB_DIR, install_shell, install_tv
from shelter.http.video import video_router
from shelter.http.ws import ws_router

__all__ = [
    "DEFAULT_TV_DIR",
    "DEFAULT_WEB_DIR",
    "Auth",
    "install_error_handler",
    "install_shell",
    "install_tv",
    "media_router",
    "oauth_router",
    "pairing_router",
    "plugin_routes_router",
    "plugin_ui_router",
    "video_router",
    "ws_router",
]
