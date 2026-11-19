"""The `OAuth` base: a connection that logs in to an account (authorization code)."""

from abc import ABC, abstractmethod
from collections.abc import Mapping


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
