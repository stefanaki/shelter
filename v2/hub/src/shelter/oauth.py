"""Account logins (§4.6): an owner starts one, the provider's redirect finishes it.

The callback carries no session cookie (a cross-site redirect; the cookie is SameSite=Strict),
so the single-use, expiring `state` is what ties it to a login an owner started. The plugin's
PKCE verifier, kept by that state, is what ties it to this hub.
"""

import secrets
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from shelter_core import InvalidArguments, NotFound, OAuth

from shelter.operations import Operations, bounded

PENDING_SECONDS = 10 * 60.0
# The plugin exchanges the code with the provider.
FINISH_TIMEOUT = 30.0


@dataclass(frozen=True, slots=True)
class _Pending:
    connection: str
    plugin: str
    expires_at: float


def callback_path(plugin: str) -> str:
    return f"/api/oauth/{plugin}/callback"


class Logins:
    """Logins in flight, in memory: a hub restart cancels them."""

    def __init__(
        self, operations: Operations, *, public_url: str | None, clock: Callable[[], float]
    ) -> None:
        self._operations = operations
        self._public_url = public_url
        self._clock = clock
        self._pending: dict[str, _Pending] = {}

    async def start(self, connection: str) -> str:
        """The provider's login URL for `connection`'s account."""
        plugin, account = self._account(connection)
        redirect_uri = self._redirect_uri(plugin)
        now = self._clock()
        self._pending = {k: p for k, p in self._pending.items() if p.expires_at > now}
        state = secrets.token_urlsafe(24)
        self._pending[state] = _Pending(connection, plugin, now + PENDING_SECONDS)
        try:
            # The `connections.oauth_start` operation bounds it.
            return await account.oauth_start(redirect_uri, state)
        except BaseException:
            self._pending.pop(state, None)
            raise

    async def finish(self, plugin: str, params: Mapping[str, str]) -> str:
        """Hand the provider's redirect to the connection that started the login; its id."""
        pending = self._pending.pop(params.get("state", ""), None)
        if pending is None or pending.expires_at <= self._clock() or pending.plugin != plugin:
            raise InvalidArguments("this login link expired or was already used; start again")
        plugin_now, account = self._account(pending.connection)
        if plugin_now != plugin:
            # Removed and added again as another plugin since the login started.
            raise InvalidArguments(f"{pending.connection} changed; start the login again")
        call = account.oauth_finish(self._redirect_uri(plugin), params)
        await bounded(f"{pending.connection} login", FINISH_TIMEOUT, call)
        return pending.connection

    def _account(self, connection: str) -> tuple[str, OAuth]:
        running = self._operations.running(connection)
        if not isinstance(running.instance, OAuth):
            raise NotFound(f"{connection} does not log in to an account")
        return running.plugin.id, running.instance

    def _redirect_uri(self, plugin: str) -> str:
        # Providers take only https redirects, except to loopback, which a phone cannot use.
        if not self._public_url or not self._public_url.startswith("https://"):
            raise InvalidArguments(
                "logging in to an account needs [hub] public_url with https (e.g. tailscale serve)"
            )
        return self._public_url.rstrip("/") + callback_path(plugin)
