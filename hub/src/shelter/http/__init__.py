"""The hub's HTTP side: only what is not JSON over the socket (D12)."""

from shelter.http.auth import Auth
from shelter.http.errors import install_error_handler
from shelter.http.pairing import pairing_router

__all__ = ["Auth", "install_error_handler", "pairing_router"]
