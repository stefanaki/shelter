import math
import re
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass

from shelter_core import (
    Caller,
    ConnectionUnavailable,
    NotFound,
    PermissionDenied,
    PluginContractError,
    PublicHandler,
    PublicRequest,
    RouteHandler,
    RouteRequest,
    RouteResponse,
)

from shelter.operations import Connections, InFlight
from shelter.operations.bounded import bounded

_LITERAL = re.compile(r"[a-z0-9_.-]+")
_PARAMETER = re.compile(r"\{([a-z_][a-z0-9_]*)(:path)?\}")


@dataclass(frozen=True, slots=True)
class Segment:
    """A literal segment, or the name of a parameter; a `rest` parameter takes the
    remaining segments."""

    text: str
    parameter: bool = False
    rest: bool = False


@dataclass(frozen=True, slots=True)
class RoutePath:
    template: str
    segments: tuple[Segment, ...]

    @classmethod
    def parse(cls, template: str) -> "RoutePath":
        """Raises `ValueError` with the reason when `template` is not a route path."""
        parts = template.split("/")
        segments: list[Segment] = []
        for index, part in enumerate(parts):
            parameter = _PARAMETER.fullmatch(part)
            if parameter is None:
                if not _LITERAL.fullmatch(part) or part in (".", ".."):
                    raise ValueError("a path is lowercase segments joined by /")
                segments.append(Segment(part))
                continue
            name, rest = parameter.group(1), parameter.group(2) is not None
            if rest and index != len(parts) - 1:
                raise ValueError(f"{{{name}:path}} must be the last segment")
            if any(segment.parameter and segment.text == name for segment in segments):
                raise ValueError(f"{{{name}}} appears twice")
            segments.append(Segment(name, parameter=True, rest=rest))
        return cls(template, tuple(segments))

    def same_requests(self, other: "RoutePath") -> bool:
        """Both paths match the same requests: they differ in their parameters' names
        only."""

        def shape(path: RoutePath) -> list[tuple[str, bool]]:
            return [("", s.rest) if s.parameter else (s.text, False) for s in path.segments]

        return shape(self) == shape(other)

    def match(self, segments: Sequence[str]) -> dict[str, str] | None:
        """The parameters' values, if the request's decoded segments match. No value climbs:
        a handler may pass it on as a path."""
        if any(_climbs(segment) for segment in segments):
            return None
        values: dict[str, str] = {}
        for index, segment in enumerate(self.segments):
            if segment.rest:
                rest = segments[index:]
                if not rest or "" in rest:
                    return None
                values[segment.text] = "/".join(rest)
                return values
            if index >= len(segments):
                return None
            given = segments[index]
            if segment.parameter:
                if not given:
                    return None
                values[segment.text] = given
            elif given != segment.text:
                return None
        return values if len(segments) == len(self.segments) else None


def _climbs(segment: str) -> bool:
    """A decoded segment may hold `/`, from `%2F`, but not climb, start with `/`, or carry
    backslashes or NUL bytes."""
    if "\x00" in segment or "\\" in segment or segment.startswith("/"):
        return True
    return any(part in (".", "..") for part in segment.split("/"))


@dataclass(frozen=True, slots=True)
class PairedRoute:
    """A route for paired clients: owners, and guests if it says so."""

    path: RoutePath
    handler: RouteHandler
    guests: bool
    timeout: float


@dataclass(frozen=True, slots=True)
class PublicRoute:
    """A route that serves requests without a token too."""

    path: RoutePath
    handler: PublicHandler
    timeout: float


type Route = PairedRoute | PublicRoute


@dataclass(frozen=True, slots=True)
class FoundRoute:
    connection: str
    route: Route
    values: Mapping[str, str]

    @property
    def public(self) -> bool:
        return isinstance(self.route, PublicRoute)

    @property
    def where(self) -> str:
        return f"{self.connection}/{self.route.path.template}"


class ConnectionRoutes:
    """The routes of one run of a connection."""

    def __init__(self, connection: str) -> None:
        self._connection = connection
        self._routes: list[Route] = []

    def add(self, template: str, handler: RouteHandler, *, guests: bool, timeout: float) -> None:
        self._routes.append(PairedRoute(self._path(template, timeout), handler, guests, timeout))

    def add_public(self, template: str, handler: PublicHandler, *, timeout: float) -> None:
        self._routes.append(PublicRoute(self._path(template, timeout), handler, timeout))

    def _path(self, template: str, timeout: float) -> RoutePath:
        where = f"{self._connection}: route {template!r}"
        try:
            path = RoutePath.parse(template)
        except ValueError as err:
            raise PluginContractError(f"{where}: {err}") from None
        if not (math.isfinite(timeout) and timeout > 0):
            raise PluginContractError(f"{where}: needs a positive timeout, not {timeout}")
        if any(route.path.same_requests(path) for route in self._routes):
            raise PluginContractError(f"{where}: registered twice")
        return path

    def find(self, segments: Sequence[str]) -> tuple[Route, dict[str, str]] | None:
        """The first route, in the order they were added, that matches."""
        for route in self._routes:
            values = route.path.match(segments)
            if values is not None:
                return route, values
        return None


class Routes:
    """The routes of every running connection, by connection id."""

    def __init__(self, connections: Connections, in_flight: InFlight) -> None:
        self._connections = connections
        self._in_flight = in_flight
        self._serving: dict[str, ConnectionRoutes] = {}

    def attach(self, connection: str, routes: ConnectionRoutes) -> Callable[[], None]:
        """Serve `routes` for `connection` while it runs. Returns the remover."""
        self._serving[connection] = routes

        def detach() -> None:
            if self._serving.get(connection) is routes:
                del self._serving[connection]

        return detach

    def find(self, connection: str, segments: Sequence[str]) -> FoundRoute:
        """The route a request's decoded path segments under `/c/<connection>/` reach."""
        routes = self._serving.get(connection)
        if routes is None or self._connections.running(connection) is None:
            if connection in self._connections.plugins():
                raise ConnectionUnavailable(f"connection {connection!r} is not running")
            raise NotFound(f"no connection {connection!r}")
        found = routes.find(segments)
        if found is None:
            raise NotFound(f"{connection} has no route {'/'.join(segments)!r}")
        route, values = found
        return FoundRoute(connection, route, values)

    async def serve(
        self,
        found: FoundRoute,
        caller: Caller | None,
        *,
        query: str,
        headers: Mapping[str, str],
    ) -> RouteResponse:
        """Run the route's handler, bounded until it returns its response. A route that is
        not public needs a `caller` of a role it allows."""
        route = found.route
        reply: Awaitable[RouteResponse]
        if isinstance(route, PublicRoute):
            reply = route.handler(PublicRequest(found.values, query, headers))
        elif caller is None:
            raise PermissionDenied(f"{found.where} is for paired clients")
        elif caller.role != "owner" and not route.guests:
            raise PermissionDenied(f"{found.where} is for owners")
        else:
            reply = route.handler(RouteRequest(found.values, query, headers, caller))
        call = self._in_flight.run(found.connection, reply)
        return await bounded(found.where, route.timeout, call)
