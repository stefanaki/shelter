"""A connection's routes under `/c/<connection>/` (§4.5): bytes and streams, the token, the
origin and the role, the bound, the errors, and `close`."""

import asyncio
from collections.abc import AsyncGenerator, AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import anyio
import httpx
import pytest
from hub_http import bearer, http_client, hub_app, served
from shelter.routes import ConnectionRoutes
from shelter_core import (
    Connection,
    ConnectionHost,
    NotFound,
    OAuthCode,
    OAuthLogin,
    OpenUrl,
    Plugin,
    PluginContractError,
    PublicRequest,
    RouteRequest,
    RouteResponse,
    Settings,
    action,
)
from supervision import WAIT, Kernel, supervising

PUBLIC_URL = "https://hub.example.ts.net"


class Board(Connection[Settings]):
    def __init__(self, host: ConnectionHost[Settings]) -> None:
        super().__init__(host)
        self.requests: list[RouteRequest] = []
        self.public_requests: list[PublicRequest] = []
        self.closed = 0
        self.closing = asyncio.Event()
        self.route("pins", self._pins, guests=True)
        self.route("echo/{name}/{rest:path}", self._echo)
        self.route("stream", self._stream)
        self.route("slow-stream", self._slow_stream, timeout=0.05)
        self.route("endless", self._endless)
        self.route("failing-stream", self._failing_stream)
        self.route("slow", self._slow, timeout=0.05)
        self.route("missing", self._missing)
        self.route("broken", self._broken)
        self.route("own-nosniff", self._own_nosniff)
        self.route("bad-header", self._bad_header)
        self.public_route("hello", self._hello)

    async def start(self) -> None: ...

    async def _close(self) -> None:
        # Releasing a source awaits, as closing a socket does.
        await asyncio.sleep(0.01)
        self.closed += 1
        self.closing.set()

    async def _pins(self, request: RouteRequest) -> RouteResponse:
        self.requests.append(request)
        headers = {"content-type": "text/plain", "cache-control": "no-store"}
        return RouteResponse(200, headers, b"milk", close=self._close)

    async def _echo(self, request: RouteRequest) -> RouteResponse:
        self.requests.append(request)
        return RouteResponse(body=b"echo")

    async def _stream(self, request: RouteRequest) -> RouteResponse:
        return RouteResponse(206, {"content-type": "video/mp4"}, chunks(3), self._close)

    async def _slow_stream(self, request: RouteRequest) -> RouteResponse:
        return RouteResponse(body=chunks(3, pause=0.03), close=self._close)

    async def _endless(self, request: RouteRequest) -> RouteResponse:
        return RouteResponse(body=chunks(None, pause=0.01), close=self._close)

    async def _failing_stream(self, request: RouteRequest) -> RouteResponse:
        async def failing() -> AsyncIterator[bytes]:
            yield b"part"
            raise RuntimeError("the source went away")

        return RouteResponse(body=failing(), close=self._close)

    async def _slow(self, request: RouteRequest) -> RouteResponse:
        await asyncio.sleep(WAIT)
        return RouteResponse()

    async def _missing(self, request: RouteRequest) -> RouteResponse:
        raise NotFound("no such pin")

    async def _broken(self, request: RouteRequest) -> RouteResponse:
        raise RuntimeError("the board fell over")

    async def _own_nosniff(self, request: RouteRequest) -> RouteResponse:
        return RouteResponse(headers={"X-Content-Type-Options": "nosniff"})

    async def _bad_header(self, request: RouteRequest) -> RouteResponse:
        # HTTP headers are latin-1: Starlette cannot send this one.
        return RouteResponse(headers={"x-place": "Ελλάδα"}, close=self._close)

    async def _hello(self, request: PublicRequest) -> RouteResponse:
        self.public_requests.append(request)
        return RouteResponse(body=b"hello")

    @action("Fall over")
    async def crash(self) -> None:
        self.spawn(self._fall())

    async def _fall(self) -> None:
        raise RuntimeError("fell over")


async def chunks(count: int | None, *, pause: float = 0.0) -> AsyncGenerator[bytes]:
    sent = 0
    while count is None or sent < count:
        await asyncio.sleep(pause)
        yield f"chunk {sent};".encode()
        sent += 1


class Down(Connection[Settings]):
    async def start(self) -> None:
        raise RuntimeError("the wall is gone")


BOARD = Plugin("board", "Board", Board)
DOWN = Plugin("down", "Down", Down)


@dataclass(frozen=True, slots=True)
class Hub:
    kernel: Kernel
    http: httpx.AsyncClient

    @property
    def board(self) -> Board:
        return self.kernel.running("board", Board)


@pytest.fixture
async def hub(tmp_path: Path) -> AsyncIterator[Hub]:
    async with supervising(tmp_path, [BOARD, DOWN]) as kernel:
        await kernel.supervisor.add("board", {})
        await kernel.until_status("board", "running")
        async with http_client(hub_app(kernel)) as http:
            yield Hub(kernel, http)


async def test_an_owner_gets_a_route_s_bytes(hub: Hub) -> None:
    owner = await bearer(hub.kernel, "owner", "Phone")

    response = await hub.http.get("/c/board/pins", headers=owner)

    assert response.status_code == 200
    assert response.content == b"milk"
    assert response.headers["content-type"] == "text/plain"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    (request,) = hub.board.requests
    (client,) = hub.kernel.clients.list()
    assert request.caller.role == "owner"
    assert request.caller.name == "Phone"
    assert request.caller.client == client.id
    assert hub.board.closed == 1


async def test_a_route_gets_its_path_values_query_and_headers(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    response = await hub.http.get(
        "/c/board/echo/a%2Fb%20c/x/y.jpg?size=small&tag=a%26b&tag=c",
        headers=owner | {"Range": "bytes=0-", "Cookie": "shelter_token=nope"},
    )

    assert response.status_code == 200
    (request,) = hub.board.requests
    assert request.values == {"name": "a/b c", "rest": "x/y.jpg"}
    assert request.query == "size=small&tag=a%26b&tag=c"
    assert request.params == {"size": "small", "tag": "c"}
    assert request.headers["range"] == "bytes=0-"
    assert "authorization" not in request.headers
    assert "cookie" not in request.headers


async def test_a_route_s_own_nosniff_header_is_kept_once(hub: Hub) -> None:
    response = await hub.http.get("/c/board/own-nosniff", headers=await bearer(hub.kernel))

    assert response.headers.get_list("x-content-type-options") == ["nosniff"]


async def test_no_path_value_climbs(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    for path in (
        "/c/board/echo/%2E%2E/x",
        "/c/board/echo/%2e/x",
        "/c/board/echo/a%2F..%2Fb/x",
        "/c/board/echo/name/a/%2E%2E/b",
        "/c/board/echo/name/a%2F..",
    ):
        assert (await hub.http.get(path, headers=owner)).status_code == 404, path
    plain = await hub.http.get("/c/board/echo/a..b/...", headers=owner)

    assert plain.status_code == 200
    (request,) = hub.board.requests
    assert request.values == {"name": "a..b", "rest": "..."}


async def test_an_encoded_slash_stays_in_the_connection_id(hub: Hub) -> None:
    response = await hub.http.get("/c/board%2Fx/pins", headers=await bearer(hub.kernel))

    assert response.status_code == 404
    assert hub.board.requests == []


async def test_a_response_that_cannot_be_built_is_closed(hub: Hub) -> None:
    with pytest.raises(UnicodeEncodeError):
        await hub.http.get("/c/board/bad-header", headers=await bearer(hub.kernel))

    assert hub.board.closed == 1


async def test_a_route_streams_its_body_and_closes_it_once(hub: Hub) -> None:
    response = await hub.http.get("/c/board/stream", headers=await bearer(hub.kernel))

    assert response.status_code == 206
    assert response.headers["content-type"] == "video/mp4"
    assert response.content == b"chunk 0;chunk 1;chunk 2;"
    assert hub.board.closed == 1


async def test_the_bound_ends_when_the_handler_returns_not_when_the_body_does(
    hub: Hub,
) -> None:
    response = await hub.http.get("/c/board/slow-stream", headers=await bearer(hub.kernel))

    assert response.status_code == 200
    assert response.content == b"chunk 0;chunk 1;chunk 2;"


async def test_a_stream_that_fails_is_closed(hub: Hub) -> None:
    with pytest.raises(RuntimeError, match="the source went away"):
        await hub.http.get("/c/board/failing-stream", headers=await bearer(hub.kernel))

    assert hub.board.closed == 1


async def test_a_stream_is_closed_when_the_client_goes_away(tmp_path: Path) -> None:
    async with supervising(tmp_path, [BOARD]) as kernel:
        await kernel.supervisor.add("board", {})
        await kernel.until_status("board", "running")
        board = kernel.running("board", Board)
        owner = await bearer(kernel)
        async with served(hub_app(kernel)) as base, httpx.AsyncClient(base_url=base) as http:
            async with http.stream("GET", "/c/board/endless", headers=owner) as response:
                async for chunk in response.aiter_raw():
                    assert chunk.startswith(b"chunk 0;")
                    break
            async with asyncio.timeout(WAIT):
                await board.closing.wait()
            await asyncio.sleep(0.05)

        assert board.closed == 1


async def test_a_stream_is_closed_when_its_request_is_cancelled(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    with anyio.move_on_after(0.05):
        await hub.http.get("/c/board/endless", headers=owner)

    assert hub.board.closed == 1


async def test_a_guest_may_use_only_a_route_for_guests(hub: Hub) -> None:
    guest = await bearer(hub.kernel, "guest")

    listed = await hub.http.get("/c/board/pins", headers=guest)
    refused = await hub.http.get("/c/board/stream", headers=guest)

    assert listed.status_code == 200
    assert refused.status_code == 403
    assert refused.json() == {"detail": "board/stream is for owners"}


async def test_a_route_needs_a_paired_client(hub: Hub) -> None:
    await hub.kernel.supervisor.add("down", {})
    await hub.kernel.until_status("down", "error")

    for path in ("/c/board/pins", "/c/board/nothing", "/c/nobody/pins", "/c/down/x"):
        response = await hub.http.get(path, headers={"Authorization": "Bearer nope"})
        assert response.status_code == 401, path
        assert response.headers["www-authenticate"] == "Bearer"
    assert hub.board.requests == []


async def test_a_public_route_answers_without_a_token(hub: Hub) -> None:
    response = await hub.http.get("/c/board/hello?state=abc", headers={"Cookie": "x=y"})

    assert response.status_code == 200
    assert response.content == b"hello"
    (request,) = hub.board.public_requests
    assert request.params == {"state": "abc"}
    assert "cookie" not in request.headers
    assert not isinstance(request, RouteRequest)


async def test_a_cross_site_request_is_refused(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    evil = await hub.http.get("/c/board/pins", headers=owner | {"Origin": "https://evil.example"})
    own = await hub.http.get("/c/board/pins", headers=owner | {"Origin": "http://hub.local"})

    assert evil.status_code == 403
    assert own.status_code == 200
    assert len(hub.board.requests) == 1


async def test_errors_take_their_statuses(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    missing = await hub.http.get("/c/board/missing", headers=owner)
    slow = await hub.http.get("/c/board/slow", headers=owner)
    broken = await hub.http.get("/c/board/broken", headers=owner)

    assert missing.status_code == 404
    assert missing.json() == {"detail": "no such pin"}
    assert slow.status_code == 504
    assert broken.status_code == 502
    assert "the board fell over" in broken.json()["detail"]


async def test_an_unknown_route_method_or_connection_is_refused(hub: Hub) -> None:
    owner = await bearer(hub.kernel)

    route = await hub.http.get("/c/board/nothing", headers=owner)
    trailing = await hub.http.get("/c/board/pins/", headers=owner)
    method = await hub.http.post("/c/board/pins", headers=owner)
    connection = await hub.http.get("/c/nobody/pins", headers=owner)

    assert route.status_code == 404
    assert trailing.status_code == 404
    assert method.status_code == 405
    assert connection.status_code == 404


async def test_a_route_of_a_connection_that_is_not_running_is_503(hub: Hub) -> None:
    await hub.kernel.supervisor.add("down", {})
    await hub.kernel.until_status("down", "error")

    response = await hub.http.get("/c/down/anything", headers=await bearer(hub.kernel))

    assert response.status_code == 503


async def test_a_route_goes_with_its_connection_and_comes_back_with_it(hub: Hub) -> None:
    owner = await bearer(hub.kernel)
    await hub.kernel.supervisor.set_enabled("board", False)

    stopped = await hub.http.get("/c/board/pins", headers=owner)
    await hub.kernel.supervisor.set_enabled("board", True)
    await hub.kernel.until_status("board", "running")
    back = await hub.http.get("/c/board/pins", headers=owner)

    assert stopped.status_code == 503
    assert back.status_code == 200


async def test_a_crashed_connection_serves_the_routes_of_its_next_run(hub: Hub) -> None:
    owner = await bearer(hub.kernel)
    first = hub.board

    await hub.kernel.call("board", "board.crash")

    async def restarted() -> bool:
        return hub.kernel.supervisor.running("board") not in (None, first)

    async with asyncio.timeout(WAIT):
        while not await restarted():  # noqa: ASYNC110
            await asyncio.sleep(0.005)
    response = await hub.http.get("/c/board/pins", headers=owner)

    assert response.status_code == 200
    assert first.requests == []
    assert len(hub.board.requests) == 1


@pytest.mark.parametrize(
    "path",
    ["", "../x", "a//b", "Pins", "a/./b", "{rest:path}/b", "{a}/{a}", "{A}", "a?b", "/a", "a/"],
)
def test_a_route_path_must_be_plain(path: str) -> None:
    with pytest.raises(PluginContractError):
        ConnectionRoutes("board").add(path, _nothing, guests=False, timeout=1.0)


def test_a_route_is_registered_once() -> None:
    routes = ConnectionRoutes("board")
    routes.add("image/{ref}", _nothing, guests=False, timeout=1.0)

    with pytest.raises(PluginContractError, match="twice"):
        routes.add_public("image/{name}", _nothing, timeout=1.0)
    with pytest.raises(PluginContractError, match="positive"):
        routes.add("other", _nothing, guests=False, timeout=0)


def test_routes_match_in_the_order_they_were_added() -> None:
    routes = ConnectionRoutes("board")
    routes.add("image/{ref}", _nothing, guests=False, timeout=1.0)
    routes.add_public("image/latest", _nothing, timeout=1.0)
    routes.add_public("{name}/latest", _nothing, timeout=1.0)

    found = routes.find(["image", "latest"])
    assert found is not None and found[0].path.template == "image/{ref}"
    found = routes.find(["video", "latest"])
    assert found is not None and found[0].path.template == "{name}/latest"


@pytest.mark.parametrize("bound", [0, -1, float("inf"), float("nan")])
def test_a_route_s_bound_is_a_finite_time_above_0(bound: float) -> None:
    with pytest.raises(PluginContractError, match="timeout"):
        ConnectionRoutes("board").add("image/{ref}", _nothing, guests=False, timeout=bound)


async def _nothing(request: PublicRequest) -> RouteResponse:
    return RouteResponse()


class AccountSettings(Settings):
    token: str | None = None


class Account(Connection[AccountSettings]):
    def __init__(self, host: ConnectionHost[AccountSettings]) -> None:
        super().__init__(host)
        self._login = OAuthLogin(self, finish=self._finish)

    async def start(self) -> None: ...

    @action("Connect your account", setup=True)
    async def connect(self) -> OpenUrl:
        return self._login.start("https://provider.test/authorize", client_id="shelter")

    async def _finish(self, code: OAuthCode) -> None:
        await self.save_settings(token=f"{code.code} with {code.redirect_uri}")


ACCOUNT = Plugin("account", "Account", Account)


async def test_an_oauth_login_finishes_through_its_route(tmp_path: Path) -> None:
    async with supervising(tmp_path, [ACCOUNT], public_url=PUBLIC_URL) as kernel:
        await kernel.supervisor.add("account", {})
        await kernel.until_status("account", "running")
        opened = await kernel.call("account", "account.connect")
        assert isinstance(opened, OpenUrl)
        state = parse_qs(urlsplit(opened.url).query)["state"][0]

        async with http_client(hub_app(kernel, public_url=PUBLIC_URL)) as http:
            done = await http.get("/c/account/oauth", params={"state": state, "code": "abc"})
            again = await http.get("/c/account/oauth", params={"state": state, "code": "abc"})

        assert done.status_code == 303
        assert done.headers["location"] == "/#/settings"
        settings = kernel.running("account", Account).settings
        assert settings.token == f"abc with {PUBLIC_URL}/c/account/oauth"
        assert again.status_code == 400
        assert "expired or was already used" in again.text
