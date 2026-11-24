from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from shelter.auth import Client, Clients, Pairing
from shelter.db import ClientRows, Database
from shelter.http import Auth, install_error_handler, pairing_router
from shelter_core import NotFound, PermissionDenied

HUB = "http://hub.local"


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class Hub:
    def __init__(self, clients: Clients, pairing: Pairing, http: httpx.AsyncClient) -> None:
        self.clients = clients
        self.pairing = pairing
        self.http = http


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
async def hub(tmp_path: Path, clock: Clock) -> AsyncIterator[Hub]:
    db = await Database.open(tmp_path / "shelter.db")
    clients = Clients(ClientRows(db), clock)
    await clients.load()
    pairing = Pairing(clock, max_pending=3)
    auth = Auth(clients, public_url="https://hub.example.ts.net")
    app = FastAPI()
    install_error_handler(app)
    app.include_router(pairing_router(pairing, clients, auth))

    # Stands in for the routes later slices put behind `auth.client`.
    @app.get("/whoami")
    async def whoami(client: Annotated[Client, Depends(auth.client)]) -> str:
        return client.name

    @app.post("/whoami")
    async def whoami_post(client: Annotated[Client, Depends(auth.client)]) -> str:
        return client.name

    transport = httpx.ASGITransport(app)
    async with httpx.AsyncClient(transport=transport, base_url=HUB) as http:
        yield Hub(clients, pairing, http)
    await db.close()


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
    assert started["approve_url"] == f"https://hub.example.ts.net/#/approve/{started['code']}"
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
    assert (await hub.http.get("/whoami")).json() == "Kitchen tablet"
    hub.http.cookies.clear()
    bearer = {"Authorization": f"Bearer {body['token']}"}
    assert (await hub.http.get("/whoami", headers=bearer)).json() == "Kitchen tablet"


async def test_a_browser_gets_no_token_in_the_body(hub: Hub) -> None:
    started = await start(hub)
    hub.pairing.approve(started["code"], "owner", name="Phone")

    body = (await check(hub, started)).json()

    assert "token" not in body
    assert body["client"]["name"] == "Phone"


async def test_an_unpaired_caller_is_refused(hub: Hub) -> None:
    assert (await hub.http.get("/whoami")).status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert (await hub.http.get("/whoami", headers=bad)).status_code == 401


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


async def test_codes_name_one_pending_request(hub: Hub) -> None:
    first = await start(hub)
    hub.pairing.approve(first["code"], "owner")

    with pytest.raises(NotFound):
        hub.pairing.approve(first["code"], "guest")
    assert [r.code for r in hub.pairing.pending()] == []


async def test_a_cross_origin_pairing_is_refused(hub: Hub) -> None:
    evil = {"Origin": "https://evil.example"}

    response = await hub.http.post("/api/pair", json={"name": "x"}, headers=evil)

    assert response.status_code == 403
    assert hub.pairing.pending() == []


async def test_the_hub_s_own_origins_may_pair(hub: Hub) -> None:
    for origin in (HUB, "https://hub.example.ts.net"):
        response = await hub.http.post("/api/pair", json={}, headers={"Origin": origin})
        assert response.status_code == 200


async def test_a_revoked_client_is_refused(hub: Hub) -> None:
    client, token = await hub.clients.create("Phone", "owner")
    bearer = {"Authorization": f"Bearer {token}"}
    assert (await hub.http.get("/whoami", headers=bearer)).status_code == 200

    await hub.clients.revoke(client.id)

    assert (await hub.http.get("/whoami", headers=bearer)).status_code == 401


async def test_a_paired_client_s_cross_origin_post_is_refused(hub: Hub) -> None:
    _, token = await hub.clients.create("Phone", "owner")
    bearer = {"Authorization": f"Bearer {token}"}

    evil = await hub.http.post("/whoami", headers=bearer | {"Origin": "https://evil.example"})

    assert evil.status_code == 403
    assert (await hub.http.post("/whoami", headers=bearer)).status_code == 200
