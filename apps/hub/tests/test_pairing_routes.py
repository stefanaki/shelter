from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from hub_http import HUB, http_client, hub_app, served
from shelter.auth import PairedClients, Pairing
from shelter_core import (
    Connection,
    ConnectionHost,
    NotFound,
    PermissionDenied,
    Plugin,
    RouteRequest,
    RouteResponse,
    Settings,
)
from supervision import supervising

PUBLIC_URL = "https://hub.example.ts.net"
WHOAMI = "/c/whoami/name"


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Whoami(Connection[Settings]):
    """Stands in for any route that needs a paired client."""

    def __init__(self, host: ConnectionHost[Settings]) -> None:
        super().__init__(host)
        self.route("name", self._name, guests=True)

    async def start(self) -> None: ...

    async def _name(self, request: RouteRequest) -> RouteResponse:
        return RouteResponse(body=request.caller.name.encode())


@dataclass(frozen=True, slots=True)
class Hub:
    clients: PairedClients
    pairing: Pairing
    http: httpx.AsyncClient


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
async def hub(tmp_path: Path, clock: Clock) -> AsyncIterator[Hub]:
    async with supervising(tmp_path, [Plugin("whoami", "Who am I", Whoami)]) as hub:
        await hub.supervisor.add("whoami", {})
        await hub.until_status("whoami", "running")
        pairing = Pairing(clock, max_pending=3)
        async with http_client(hub_app(hub, pairing=pairing, public_url=PUBLIC_URL)) as http:
            yield Hub(hub.clients, pairing, http)


async def start(hub: Hub, name: str = "Kitchen tablet") -> dict[str, Any]:
    response = await hub.http.post("/api/pair", json={"name": name})
    assert response.status_code == 200
    return response.json()


async def check(hub: Hub, started: dict[str, Any], *, want_token: bool = False) -> httpx.Response:
    body = {"request_id": started["request_id"], "secret": started["secret"]}
    return await hub.http.post("/api/pair/check", json=body | {"want_token": want_token})


async def test_a_client_pairs_end_to_end(hub: Hub) -> None:
    started = await start(hub)
    assert len(started["code"]) == 6
    assert started["approve_url"] == f"{PUBLIC_URL}/#/approve/{started['code']}"
    assert (await check(hub, started)).json() == {"status": "pending"}

    hub.pairing.approve(started["code"], "guest")
    checked = await check(hub, started, want_token=True)

    body = checked.json()
    assert body["status"] == "approved"
    assert body["client"]["name"] == "Kitchen tablet"
    assert body["client"]["role"] == "guest"
    cookie = checked.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    # The cookie the browser got authenticates it; so does the token as a bearer.
    assert (await hub.http.get(WHOAMI)).text == "Kitchen tablet"
    hub.http.cookies.clear()
    bearer = {"Authorization": f"Bearer {body['token']}"}
    assert (await hub.http.get(WHOAMI, headers=bearer)).text == "Kitchen tablet"


async def test_a_browser_gets_no_token_in_the_body(hub: Hub) -> None:
    started = await start(hub)
    hub.pairing.approve(started["code"], "owner", name="Phone")

    body = (await check(hub, started)).json()

    assert "token" not in body
    assert body["client"]["name"] == "Phone"


async def test_an_unpaired_caller_is_refused(hub: Hub) -> None:
    assert (await hub.http.get(WHOAMI)).status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert (await hub.http.get(WHOAMI, headers=bad)).status_code == 401


async def test_a_finished_request_can_be_collected_once(hub: Hub) -> None:
    started = await start(hub)
    hub.pairing.approve(started["code"], "owner")
    assert (await check(hub, started)).json()["status"] == "approved"

    assert (await check(hub, started)).status_code == 404
    assert len(hub.clients.list()) == 1


async def test_a_wrong_secret_does_not_collect(hub: Hub) -> None:
    started = await start(hub)
    hub.pairing.approve(started["code"], "owner")

    assert (await check(hub, started | {"secret": "guess"})).status_code == 404
    assert (await check(hub, started)).json()["status"] == "approved"


async def test_a_non_ascii_secret_does_not_collect(hub: Hub) -> None:
    started = await start(hub)

    assert (await check(hub, started | {"secret": "κλειδί"})).status_code == 404


async def test_a_denied_request_creates_no_client(hub: Hub) -> None:
    started = await start(hub)
    hub.pairing.deny(started["code"])

    assert (await check(hub, started)).json() == {"status": "denied"}
    assert hub.clients.list() == []


async def test_a_request_expires(hub: Hub, clock: Clock) -> None:
    started = await start(hub)
    clock.now += 10 * 60

    assert hub.pairing.pending() == []
    with pytest.raises(NotFound):
        hub.pairing.approve(started["code"], "owner")
    assert (await check(hub, started)).status_code == 404


async def test_pending_requests_are_capped(hub: Hub) -> None:
    for n in range(3):
        await start(hub, f"device {n}")

    response = await hub.http.post("/api/pair", json={"name": "one more"})

    assert response.status_code == 403
    with pytest.raises(PermissionDenied):
        hub.pairing.create("again")


async def test_a_cross_origin_pairing_is_refused(hub: Hub) -> None:
    for origin in ("https://evil.example", "null", "http://hub.example.ts.net"):
        response = await hub.http.post("/api/pair", json={"name": "x"}, headers={"Origin": origin})
        assert response.status_code == 403, origin
    assert hub.pairing.pending() == []

    started = await start(hub)
    checked = await hub.http.post(
        "/api/pair/check",
        json={"request_id": started["request_id"], "secret": started["secret"]},
        headers={"Origin": "https://evil.example"},
    )
    assert checked.status_code == 403


async def test_the_hub_s_own_origins_may_pair(hub: Hub) -> None:
    for origin in (HUB, PUBLIC_URL):
        response = await hub.http.post("/api/pair", json={}, headers={"Origin": origin})
        assert response.status_code == 200


# What a proxy in front of the hub adds, for a browser at https://hub.example.
PROXIED = {
    "Origin": "https://hub.example",
    "X-Forwarded-Host": "hub.example",
    "X-Forwarded-Proto": "https",
    "X-Forwarded-For": "203.0.113.7",
}


async def test_a_proxy_on_this_machine_is_believed_about_the_host_it_serves(
    tmp_path: Path,
) -> None:
    async with (
        supervising(tmp_path, []) as hub,
        served(hub_app(hub)) as url,
        httpx.AsyncClient(base_url=url) as http,
    ):
        proxied = await http.post("/api/pair", json={}, headers=PROXIED)
        assert proxied.status_code == 200

        direct = await http.post("/api/pair", json={}, headers={"Origin": PROXIED["Origin"]})
        assert direct.status_code == 403


async def test_a_forwarded_host_from_another_machine_is_not_believed(tmp_path: Path) -> None:
    async with supervising(tmp_path, []) as hub:
        transport = httpx.ASGITransport(hub_app(hub), client=("203.0.113.7", 40000))
        async with httpx.AsyncClient(transport=transport, base_url=HUB) as http:
            response = await http.post("/api/pair", json={}, headers=PROXIED)

    assert response.status_code == 403


async def test_a_revoked_client_is_refused(hub: Hub) -> None:
    client, token = await hub.clients.create("Phone", "owner")
    bearer = {"Authorization": f"Bearer {token}"}
    assert (await hub.http.get(WHOAMI, headers=bearer)).status_code == 200

    await hub.clients.revoke(client.id)

    assert (await hub.http.get(WHOAMI, headers=bearer)).status_code == 401


async def test_a_paired_client_s_cross_origin_request_is_refused(hub: Hub) -> None:
    _, token = await hub.clients.create("Phone", "owner")
    bearer = {"Authorization": f"Bearer {token}"}

    evil = await hub.http.get(WHOAMI, headers=bearer | {"Origin": "https://evil.example"})

    assert evil.status_code == 403
    assert (await hub.http.get(WHOAMI, headers=bearer)).status_code == 200
