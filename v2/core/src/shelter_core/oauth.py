"""The `OAuth` base: a connection that logs in to an account (authorization code)."""

import base64
import hashlib
import secrets
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass


class OAuth(ABC):
    """Implemented by a connection that needs an account. The hub serves both ends: the
    owner starts the login, and the provider redirects to `/api/oauth/<plugin>/callback`.
    Both methods are hub-only: called in-process, never operations."""

    @abstractmethod
    async def oauth_start(self, redirect_uri: str, state: str) -> str:
        """The provider's login URL to send the owner to. It must carry `state`: the hub
        made it, and it names this connection when the callback comes back."""

    @abstractmethod
    async def oauth_finish(self, redirect_uri: str, params: Mapping[str, str]) -> None:
        """Handle the callback's query (`code`, `state` or `error`): exchange the code and
        keep the tokens with `save_settings`. Raise `InvalidArguments` for a bad callback."""


@dataclass(frozen=True, slots=True)
class Pkce:
    """A PKCE pair (RFC 7636, S256). A plugin sends `challenge` in the login URL and keeps
    the pair by the hub's `state` until `oauth_finish` sends `verifier` with the code."""

    verifier: str
    challenge: str

    @classmethod
    def new(cls) -> "Pkce":
        verifier = secrets.token_urlsafe(64)
        digest = hashlib.sha256(verifier.encode()).digest()
        return cls(verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode())
