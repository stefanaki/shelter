import asyncio
import base64
import hashlib
import re
from urllib.parse import parse_qs, urlencode, urlsplit

import pytest
from core_doubles import Host
from shelter_core import (
    Connection,
    ConnectionHost,
    InvalidArguments,
    OAuthCode,
    OAuthLogin,
    OpenUrl,
    OperationFailed,
    PublicRequest,
    RouteResponse,
    Secret,
    Settings,
)
from shelter_core.oauth import Pkce

PROVIDER = "https://provider.test/authorize"
CALLBACK = "https://hub.example/c/account/oauth"


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


FINISH_SECONDS = 0.05


class AccountSettings(Settings):
    refresh_token: Secret[str] | None = None


class Account(Connection[AccountSettings]):
    """Logs in as a provider's plugin would, and keeps the code it was given."""

    def __init__(self, host: ConnectionHost[AccountSettings]) -> None:
        super().__init__(host)
        self.codes: list[OAuthCode] = []
        self.clock = Clock()
        self.login = OAuthLogin(self, finish=self._finish, clock=self.clock, timeout=FINISH_SECONDS)

    async def start(self) -> None: ...

    async def _finish(self, code: OAuthCode) -> None:
        match code.code:
            case "refused":
                raise InvalidArguments("the provider refused the code")
            case "unreachable":
                raise OperationFailed("the provider did not answer")
            case "broken":
                raise RuntimeError("a bug in the plugin")
            case "slow":
                await asyncio.sleep(10)
            case _:
                self.codes.append(code)
                await self.save_settings(refresh_token=f"token for {code.code}")


def new_account(
    id: str = "account", public_url: str | None = "https://hub.example"
) -> tuple[Account, Host[AccountSettings]]:
    host = Host(AccountSettings(), id=id, public_url=public_url)
    return Account(host), host


def query_of(url: OpenUrl) -> dict[str, str]:
    return {k: v[0] for k, v in parse_qs(urlsplit(url.url).query).items()}


async def redirect(host: Host[AccountSettings], **params: str) -> RouteResponse:
    """The provider sends the browser back: no token comes with it."""
    request = PublicRequest(values={}, query=urlencode(params), headers={})
    return await host.public_routes["oauth"].handler(request)


def page(response: RouteResponse) -> str:
    assert isinstance(response.body, bytes)
    return response.body.decode()


def test_it_registers_a_public_route_that_outlasts_the_exchange() -> None:
    _, host = new_account()
    assert host.public_routes["oauth"].timeout > FINISH_SECONDS


def test_start_sends_the_owner_to_the_provider() -> None:
    account, _ = new_account()

    url = account.login.start(PROVIDER, client_id="shelter", scopes=["read", "play"])

    assert url.url.startswith(f"{PROVIDER}?")
    query = query_of(url)
    assert query.pop("state")
    assert query.pop("code_challenge")
    assert query == {
        "response_type": "code",
        "client_id": "shelter",
        "redirect_uri": CALLBACK,
        "code_challenge_method": "S256",
        "scope": "read play",
    }


async def test_a_login_round_trip_keeps_the_pkce_verifier() -> None:
    account, host = new_account()
    query = query_of(account.login.start(PROVIDER, client_id="shelter"))

    response = await redirect(host, code="abc", state=query["state"])

    assert (response.status, response.headers["location"]) == (303, "/#/settings")
    (code,) = account.codes
    assert (code.code, code.redirect_uri) == ("abc", CALLBACK)
    digest = hashlib.sha256(code.verifier.encode()).digest()
    assert query["code_challenge"] == base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    token = account.settings.refresh_token
    assert token is not None and token.get_secret_value() == "token for abc"


async def test_a_state_is_used_once() -> None:
    account, host = new_account()
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]
    assert (await redirect(host, code="abc", state=state)).status == 303

    again = await redirect(host, code="abc", state=state)

    assert again.status == 400
    assert again.headers["content-type"].startswith("text/html")
    assert "expired or was already used" in page(again)
    assert len(account.codes) == 1


async def test_a_state_expires() -> None:
    account, host = new_account()
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]
    account.clock.now += 11 * 60

    response = await redirect(host, code="abc", state=state)

    assert response.status == 400
    assert account.codes == []


async def test_another_connection_s_state_is_refused() -> None:
    account, _ = new_account()
    other, other_host = new_account("other")
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]

    response = await redirect(other_host, code="abc", state=state)

    assert response.status == 400
    assert (account.codes, other.codes) == ([], [])


async def test_an_unknown_state_is_refused() -> None:
    account, host = new_account()

    response = await redirect(host, code="abc", state="forged")

    assert response.status == 400
    assert account.codes == []


async def test_the_provider_s_refusal_is_shown_escaped() -> None:
    account, host = new_account()
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]

    response = await redirect(host, error="<b>access_denied</b>", state=state)

    assert response.status == 400
    assert "&lt;b&gt;access_denied&lt;/b&gt;" in page(response)
    assert "<b>" not in page(response)
    assert account.codes == []


async def test_a_redirect_without_a_code_is_refused() -> None:
    account, host = new_account()
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]

    response = await redirect(host, state=state)

    assert response.status == 400
    assert account.codes == []


@pytest.mark.parametrize(
    ("code", "status", "shown"),
    [
        ("refused", 400, "the provider refused the code"),
        ("unreachable", 502, "the provider did not answer"),
        ("slow", 504, "did not finish within"),
        ("broken", 500, "the login failed"),
    ],
)
async def test_a_failed_exchange_is_shown(code: str, status: int, shown: str) -> None:
    account, host = new_account()
    state = query_of(account.login.start(PROVIDER, client_id="shelter"))["state"]

    response = await redirect(host, code=code, state=state)

    assert response.status == status
    assert shown in page(response)
    assert account.settings.refresh_token is None


async def test_a_ninth_login_drops_the_first() -> None:
    account, host = new_account()
    states = [
        query_of(account.login.start(PROVIDER, client_id="shelter"))["state"] for _ in range(9)
    ]

    first = await redirect(host, code="abc", state=states[0])
    second = await redirect(host, code="abc", state=states[1])

    assert (first.status, second.status) == (400, 303)


@pytest.mark.parametrize("public_url", [None, "http://hub.example"])
def test_a_login_needs_an_https_public_url(public_url: str | None) -> None:
    account, _ = new_account(public_url=public_url)

    with pytest.raises(InvalidArguments, match="public_url"):
        account.login.start(PROVIDER, client_id="shelter")


def test_a_pkce_challenge_is_the_s256_of_its_verifier() -> None:
    pkce = Pkce.new()

    digest = hashlib.sha256(pkce.verifier.encode()).digest()
    assert pkce.challenge == base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    # RFC 7636: 43 to 128 unreserved characters.
    assert re.fullmatch(r"[A-Za-z0-9._~-]{43,128}", pkce.verifier)
    assert Pkce.new().verifier != pkce.verifier
