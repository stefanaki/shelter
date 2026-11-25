"""Routes (§4.5): a connection serves bytes over HTTP under `/c/<connection>/`."""

from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from urllib.parse import parse_qsl

from shelter_core.caller import Caller

ROUTE_TIMEOUT = 10.0


def route_path(connection: str, path: str) -> str:
    """The URL path, from the hub's root, of a connection's route."""
    return f"/c/{connection}/{path}"


@dataclass(frozen=True, slots=True)
class PublicRequest:
    """A GET of a connection's route as a public route's handler gets it: with no caller,
    since the request may carry no token.

    `values`: the path's `{name}` values, decoded. `query`: the query string as sent,
    without `?`. `headers`: by lowercase name, without the client's credentials
    (`authorization`, `cookie`).
    """

    values: Mapping[str, str]
    query: str
    headers: Mapping[str, str]

    @property
    def params(self) -> dict[str, str]:
        """The query's parameters, decoded. Of a repeated name, the last one counts."""
        return dict(parse_qsl(self.query))


@dataclass(frozen=True, slots=True)
class RouteRequest(PublicRequest):
    """A GET of a connection's route by a paired client, whose role the kernel checked."""

    caller: Caller


@dataclass(frozen=True, slots=True)
class RouteResponse:
    """`body`: bytes, or chunks sent as the client reads them. `close`: called once however
    the response ends, sent in full or not, to release what the body reads from."""

    status: int = 200
    headers: Mapping[str, str] = field(default_factory=dict[str, str])
    body: bytes | AsyncIterator[bytes] = b""
    close: Callable[[], Awaitable[None]] | None = None


type RouteHandler = Callable[[RouteRequest], Awaitable[RouteResponse]]
type PublicHandler = Callable[[PublicRequest], Awaitable[RouteResponse]]
