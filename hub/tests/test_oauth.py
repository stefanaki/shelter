"""Account logins (§4.6): the owner starts one, the provider's redirect finishes it."""

import asyncio
import base64
import hashlib
from collections.abc import AsyncIterator, Mapping
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from live import NOTES, WAIT, Running, call, result, serve, synced
from shelter.config import Config, HubSettings
from shelter_core import (
    Connection,
    InvalidArguments,
    OAuth,
    Pkce,
    Plugin,
    Scope,
    Secret,
    Settings,
)

PUBLIC_URL = "https://hub.example"
CALLBACK = f"{PUBLIC_URL}/api/oauth/account/callback"
PROVIDER = "https://provider.test"


class AccountSettings(Settings):
    refresh_token: Secret[str] | None = None


class Account(Connection[AccountSettings], OAuth):
    """Logs in as a provider's plugin would: PKCE kept by the hub's `state`."""

    def __init__(self, scope: Scope, settings: AccountSettings) -> None:
        super().__init__(scope, settings)
        self._logins: dict[str, Pkce] = {}

    async def start(self) -> None: ...

    async def health(self) -> str | None:
        return None if self.settings.refresh_token else "no account connected"

    async def oauth_start(self, redirect_uri: str, state: str) -> str:
        pkce = self._logins[state] = Pkce.new()
        query = httpx.QueryParams(
            redirect_uri=redirect_uri,
            state=state,
            code_challenge=pkce.challenge,
            code_challenge_method="S256",
        )
        return f"{PROVIDER}/authorize?{query}"

    async def oauth_finish(self, redirect_uri: str, params: Mapping[str, str]) -> None:
        if error := params.get("error"):
            raise InvalidArguments(f"the provider said {error}")
        pkce = self._logins.pop(params["state"])
        async with asyncio.timeout(WAIT):
            response = await self.http.post(
                f"{PROVIDER}/token",
                data={
                    "code": params["code"],
                    "code_verifier": pkce.verifier,
                    "redirect_uri": redirect_uri,
                },
            )
        response.raise_for_status()
        await self.save_settings(refresh_token=response.json()["refresh_token"])


ACCOUNT = Plugin("account", "Account", Account)


class Provider:
    """The provider's token endpoint: it hands out a token for a code whose PKCE matches."""

    def __init__(self) -> None:
        self.challenges: dict[str, str] = {}  # code -> challenge

    def authorize(self, url: str) -> str:
        """The owner logs in: the provider redirects to the callback with a code."""
        query = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        assert query["code_challenge_method"] == "S256"
        code = f"code{len(self.challenges)}"
        self.challenges[code] = query["code_challenge"]
        path = urlsplit(query["redirect_uri"]).path
        return f"{path}?{httpx.QueryParams(code=code, state=query['state'])}"

    def handle(self, request: httpx.Request) -> httpx.Response:
        form = parse_qs(request.content.decode())
        challenge = self.challenges.pop(form["code"][0], None)
        digest = hashlib.sha256(form["code_verifier"][0].encode()).digest()
        if challenge != base64.urlsafe_b64encode(digest).rstrip(b"=").decode():
            return httpx.Response(400, json={"error": "invalid_grant"})
        assert form["redirect_uri"] == [CALLBACK]
        return httpx.Response(200, json={"refresh_token": "fresh"})


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def provider() -> Provider:
    return Provider()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
async def hub(tmp_path: Path, provider: Provider, clock: Clock) -> AsyncIterator[Running]:
    config = Config(hub=HubSettings(public_url=PUBLIC_URL))
    transport = httpx.MockTransport(provider.handle)
    async with serve(
        tmp_path, [NOTES, ACCOUNT], config, clock=clock, transport=transport
    ) as running:
        await add_account(running)
        yield running


async def add_account(running: Running) -> None:
    await running.hub.connections.add("account", {})
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get("account")).status != "running":  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def start(running: Running, connection: str = "account") -> str:
    ws, _ = await synced(running)
    async with ws:
        return (await result(ws, 1, "connections.oauth_start", id=connection))["url"]


async def callback(running: Running, path: str) -> httpx.Response:
    # The provider redirects the browser: no token or cookie comes with it.
    async with httpx.AsyncClient(base_url=running.base) as http:
        return await http.get(path)


async def refresh_token(running: Running) -> object:
    return (await running.hub.connections.get("account")).settings.get("refresh_token")


async def test_a_login_round_trip_stores_the_account(hub: Running, provider: Provider) -> None:
    url = await start(hub)

    assert url.startswith(f"{PROVIDER}/authorize?")
    response = await callback(hub, provider.authorize(url))

    assert response.status_code == 303
    assert response.headers["location"] == "/#/settings"
    assert await refresh_token(hub) == "fresh"
    ws, sync = await synced(hub)
    await ws.close()
    account = next(c for c in sync["connections"] if c["id"] == "account")
    assert account["health"] == {"level": "ok", "problem": None}


async def test_a_state_is_used_once(hub: Running, provider: Provider) -> None:
    back = provider.authorize(await start(hub))
    assert (await callback(hub, back)).status_code == 303

    again = await callback(hub, back)

    assert again.status_code == 400
    assert again.headers["content-type"].startswith("text/html")
    assert "expired or was already used" in again.text


async def test_a_state_expires(hub: Running, provider: Provider, clock: Clock) -> None:
    back = provider.authorize(await start(hub))
    clock.now += 11 * 60

    response = await callback(hub, back)

    assert response.status_code == 400
    assert await refresh_token(hub) is None


async def test_a_state_names_its_plugin(hub: Running, provider: Provider) -> None:
    back = provider.authorize(await start(hub)).replace("/account/", "/notes/")

    response = await callback(hub, back)

    assert response.status_code == 400
    assert await refresh_token(hub) is None


async def test_an_unknown_state_is_refused(hub: Running) -> None:
    response = await callback(hub, "/api/oauth/account/callback?code=x&state=forged")

    assert response.status_code == 400


async def test_the_provider_s_refusal_is_shown_escaped(hub: Running, provider: Provider) -> None:
    state = parse_qs(urlsplit(await start(hub)).query)["state"][0]
    query = httpx.QueryParams(error="<b>access_denied</b>", state=state)

    response = await callback(hub, f"/api/oauth/account/callback?{query}")

    assert response.status_code == 400
    assert "&lt;b&gt;access_denied&lt;/b&gt;" in response.text
    assert "<b>" not in response.text


async def test_a_connection_without_an_account_cannot_start(hub: Running) -> None:
    ws, _ = await synced(hub)
    async with ws:
        answer = (await call(ws, 1, "connections.oauth_start", id="notes"))[-1]
        missing = (await call(ws, 2, "connections.oauth_start", id="nobody"))[-1]

    assert answer["error"]["code"] == "not_found"
    assert missing["error"]["code"] == "not_found"


async def test_a_stopped_connection_cannot_start(hub: Running) -> None:
    await hub.hub.connections.set_enabled("account", False)
    ws, _ = await synced(hub)
    async with ws:
        answer = (await call(ws, 1, "connections.oauth_start", id="account"))[-1]

    assert answer["error"]["code"] == "unavailable"


async def test_a_login_needs_an_https_public_url(tmp_path: Path) -> None:
    async with serve(tmp_path, [NOTES, ACCOUNT]) as running:
        await add_account(running)
        ws, _ = await synced(running)
        async with ws:
            answer = (await call(ws, 1, "connections.oauth_start", id="account"))[-1]

    assert answer["error"]["code"] == "invalid_arguments"
    assert "public_url" in answer["error"]["message"]


async def test_guests_cannot_start_a_login(hub: Running) -> None:
    ws, _ = await synced(hub, "guest")
    async with ws:
        answer = (await call(ws, 1, "connections.oauth_start", id="account"))[-1]

    assert answer["error"]["code"] == "permission_denied"


async def test_plugins_say_which_log_in_to_an_account(hub: Running) -> None:
    ws, _ = await synced(hub)
    async with ws:
        plugins = await result(ws, 1, "connections.plugins")

    assert {p["id"]: p["oauth"] for p in plugins} == {"notes": False, "account": True}
