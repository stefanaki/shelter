"""A single plugin's own HTTP routes under `/api/<plugin>/` (§4.7)."""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from live import NOTES, WAIT, Running, serve
from pydantic import BaseModel, Field
from shelter.app import create_app
from shelter.http.plugin_routes import MAX_BODY
from shelter.routes import KERNEL_PREFIXES, ScopeRoutes
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    NotFound,
    Plugin,
    PluginContractError,
    RouteCaller,
    Scope,
    Settings,
)


class PinIn(BaseModel):
    text: str = Field(max_length=20)


class Pinned(BaseModel):
    client: str
    name: str
    role: str
    text: str


class Nothing(BaseModel):
    pass


class Pins(BaseModel):
    texts: list[str]


class Board(Connection[Settings]):
    def __init__(self, scope: Scope, settings: Settings) -> None:
        super().__init__(scope, settings)
        self._pins: list[str] = []
        self.routes.get("pins", self._list, guests=True)
        self.routes.post("pins/add", self._add, body=PinIn)
        self.routes.post("pins/clear", self._clear, body=Nothing)
        self.routes.get("slow", self._slow, timeout=0.05)
        self.routes.get("missing", self._missing)
        self.routes.get("broken", self._broken)

    async def start(self) -> None: ...

    async def _list(self, caller: RouteCaller) -> Pins:
        return Pins(texts=self._pins)

    async def _add(self, caller: RouteCaller, pin: PinIn) -> Pinned:
        self._pins.append(pin.text)
        return Pinned(client=caller.client, name=caller.name, role=caller.role, text=pin.text)

    async def _clear(self, caller: RouteCaller, _: Nothing) -> None:
        self._pins.clear()

    async def _slow(self, caller: RouteCaller) -> None:
        await asyncio.sleep(WAIT)

    async def _missing(self, caller: RouteCaller) -> None:
        raise NotFound("no such pin")

    async def _broken(self, caller: RouteCaller) -> None:
        raise RuntimeError("the board fell over")


class Down(Connection[Settings]):
    async def start(self) -> None:
        raise ConnectionUnavailable("the wall is gone")


class Wanderer(Connection[Settings]):
    """Not single: it may not have routes."""

    def __init__(self, scope: Scope, settings: Settings) -> None:
        super().__init__(scope, settings)
        self.routes.get("here", self._here)

    async def start(self) -> None: ...

    async def _here(self, caller: RouteCaller) -> None: ...


class Clash(Connection[Settings]):
    """Named like a kernel route."""

    def __init__(self, scope: Scope, settings: Settings) -> None:
        super().__init__(scope, settings)
        self.routes.get("here", self._here)

    async def start(self) -> None: ...

    async def _here(self, caller: RouteCaller) -> None: ...


class Fragile(Connection[Settings]):
    """Crashes when told to; the supervisor starts it again."""

    def __init__(self, scope: Scope, settings: Settings) -> None:
        super().__init__(scope, settings)
        self._crash = asyncio.Event()
        self.routes.get("ping", self._ping)
        self.routes.post("crash", self._crash_now, body=Nothing)

    async def start(self) -> None:
        self.spawn(self._fall())

    async def _fall(self) -> None:
        await self._crash.wait()
        raise RuntimeError("fell over")

    async def _ping(self, caller: RouteCaller) -> Nothing:
        return Nothing()

    async def _crash_now(self, caller: RouteCaller, _: Nothing) -> None:
        self._crash.set()


BOARD = Plugin("board", "Board", Board, single=True)
DOWN = Plugin("down", "Down", Down, single=True)
WANDERER = Plugin("wanderer", "Wanderer", Wanderer)
CLASH = Plugin("video", "Video", Clash, single=True)
FRAGILE = Plugin("fragile", "Fragile", Fragile, single=True)


@pytest.fixture
async def hub(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES, BOARD, DOWN, WANDERER, CLASH, FRAGILE]) as running:
        await settled(running, "board", "running")
        yield running


async def settled(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def http(running: Running, role: str = "owner") -> httpx.AsyncClient:
    token = await running.token(role)
    headers = {"Authorization": f"Bearer {token}"}
    return httpx.AsyncClient(base_url=running.base, headers=headers, timeout=WAIT)


async def test_an_owner_posts_to_a_route_with_its_body(hub: Running) -> None:
    async with await http(hub) as client:
        response = await client.post("/api/board/pins/add", json={"text": "milk"})
        listed = await client.get("/api/board/pins")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    owner = next(c for c in hub.hub.clients.list() if c.name == "owner phone")
    assert response.json() == {
        "client": owner.id,
        "name": "owner phone",
        "role": "owner",
        "text": "milk",
    }
    assert listed.json() == {"texts": ["milk"]}


async def test_a_route_without_a_reply_answers_204(hub: Running) -> None:
    async with await http(hub) as client:
        await client.post("/api/board/pins/add", json={"text": "milk"})
        response = await client.post("/api/board/pins/clear", json={})
        listed = await client.get("/api/board/pins")

    assert response.status_code == 204
    assert listed.json() == {"texts": []}


async def test_a_guest_may_use_only_a_route_for_guests(hub: Running) -> None:
    async with await http(hub, "guest") as client:
        listed = await client.get("/api/board/pins")
        refused = await client.post("/api/board/pins/add", json={"text": "milk"})

    assert listed.status_code == 200
    assert refused.status_code == 403


async def test_a_route_needs_a_paired_client(hub: Running) -> None:
    async with httpx.AsyncClient(base_url=hub.base) as client:
        response = await client.get("/api/board/pins")

    assert response.status_code == 401


async def test_a_cross_site_post_is_refused(hub: Running) -> None:
    async with await http(hub) as client:
        response = await client.post(
            "/api/board/pins/add", json={"text": "milk"}, headers={"Origin": "https://evil.test"}
        )

    assert response.status_code == 403


async def test_a_body_that_does_not_fit_is_refused(hub: Running) -> None:
    async with await http(hub) as client:
        long = await client.post("/api/board/pins/add", json={"text": "x" * 21})
        not_json = await client.post("/api/board/pins/add", content=b"{")

    assert long.status_code == 400
    assert "text" in long.json()["detail"]
    assert not_json.status_code == 400


async def test_errors_take_the_statuses_of_the_other_routes(hub: Running) -> None:
    async with await http(hub) as client:
        missing = await client.get("/api/board/missing")
        slow = await client.get("/api/board/slow")
        broken = await client.get("/api/board/broken")

    assert missing.status_code == 404
    assert missing.json() == {"detail": "no such pin"}
    assert slow.status_code == 504
    assert broken.status_code == 500
    assert "the board fell over" in broken.json()["detail"]


async def test_an_unknown_route_or_plugin_is_404(hub: Running) -> None:
    async with await http(hub) as client:
        route = await client.get("/api/board/nothing")
        method = await client.get("/api/board/pins/add")
        plugin = await client.get("/api/nobody/pins")

    assert route.status_code == 404
    assert method.status_code == 404
    assert plugin.status_code == 404


async def test_a_route_of_a_connection_that_is_not_running_is_503(hub: Running) -> None:
    await settled(hub, "down", "error")

    async with await http(hub) as client:
        response = await client.get("/api/down/anything")

    assert response.status_code == 503


async def test_a_route_goes_with_its_connection_and_comes_back_with_it(hub: Running) -> None:
    await settled(hub, "fragile", "running")
    async with await http(hub) as client:
        assert (await client.post("/api/fragile/crash", json={})).status_code == 204
        await settled(hub, "fragile", "error")
        down = await client.get("/api/fragile/ping")
        await settled(hub, "fragile", "running")
        back = await client.get("/api/fragile/ping")

    assert down.status_code == 503
    assert back.status_code == 200


async def test_a_body_over_the_limit_is_refused(hub: Running) -> None:
    # Valid JSON that `PinIn` takes, so only the size refuses it.
    big = json.dumps({"text": "milk", "pad": "x" * MAX_BODY}).encode()

    async def chunks() -> AsyncIterator[bytes]:
        for start in range(0, len(big), 1024):
            yield big[start : start + 1024]

    async with await http(hub) as client:
        sized = await client.post("/api/board/pins/add", content=big)
        chunked = await client.post("/api/board/pins/add", content=chunks())

    for response in (sized, chunked):
        assert response.status_code == 400
        assert str(MAX_BODY) in response.json()["detail"]


CATCH_ALL = "/api/{plugin}/{path:path}"


async def test_the_kernel_s_api_prefixes_are_known(hub: Running) -> None:
    app = create_app(hub.hub)
    paths = [getattr(r, "path", "") for r in app.routes]
    prefixes = {p.split("/")[2] for p in paths if p.startswith("/api/") and p != CATCH_ALL}

    assert prefixes <= KERNEL_PREFIXES


async def test_a_plugin_that_is_not_single_cannot_have_routes(hub: Running) -> None:
    await hub.hub.connections.add("wanderer", {})
    await settled(hub, "wanderer", "error")

    info = await hub.hub.connections.get("wanderer")

    assert info.problem is not None
    assert "single" in info.problem


async def test_a_plugin_named_like_a_kernel_route_cannot_have_routes(hub: Running) -> None:
    await settled(hub, "video", "error")

    info = await hub.hub.connections.get("video")

    assert info.problem is not None
    assert "kernel" in info.problem


def test_a_route_path_must_be_plain() -> None:
    with pytest.raises(PluginContractError):
        ScopeRoutes("board", BOARD).get("../x", _nothing)


async def _nothing(caller: RouteCaller) -> None: ...
