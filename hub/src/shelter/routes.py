"""Single plugins' own HTTP routes (§4.7): what each running connection registered, and the
calls to them."""

import re
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Literal, cast

from pydantic import BaseModel, ValidationError
from shelter_core import (
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    PermissionDenied,
    Plugin,
    PluginContractError,
    RouteCaller,
)
from shelter_core.routes import DEFAULT_TIMEOUT

from shelter.operations import bounded
from shelter.validation import summarize

type Method = Literal["GET", "POST"]
type _Handler = Callable[[RouteCaller, BaseModel | None], Awaitable[BaseModel | None]]

# The kernel's own routes under /api/ come first, so a plugin of these names is never reached.
KERNEL_PREFIXES = frozenset({"pair", "ws", "oauth", "media", "video"})
_PATH = re.compile(r"[a-z0-9_-]+(/[a-z0-9_-]+)*")


@dataclass(frozen=True, slots=True)
class Route:
    """One registered route: `handler` takes the parsed body, `None` for `GET`."""

    handler: _Handler
    body: type[BaseModel] | None
    guests: bool
    timeout: float


class ScopeRoutes:
    """A connection's `self.routes` (`shelter_core.Routes`), cleared when it stops."""

    def __init__(self, connection: str, plugin: Plugin) -> None:
        self._connection = connection
        self._plugin = plugin
        self._routes: dict[tuple[Method, str], Route] = {}
        self._closed = False

    def get(
        self,
        path: str,
        handler: Callable[[RouteCaller], Awaitable[BaseModel | None]],
        *,
        guests: bool = False,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        async def call(caller: RouteCaller, _: BaseModel | None) -> BaseModel | None:
            return await handler(caller)

        self._add("GET", path, Route(call, None, guests, timeout))

    def post[M: BaseModel](
        self,
        path: str,
        handler: Callable[[RouteCaller, M], Awaitable[BaseModel | None]],
        *,
        body: type[M],
        guests: bool = False,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        async def call(caller: RouteCaller, parsed: BaseModel | None) -> BaseModel | None:
            return await handler(caller, cast(M, parsed))

        self._add("POST", path, Route(call, body, guests, timeout))

    def _add(self, method: Method, path: str, route: Route) -> None:
        where = f"{self._connection}: route {method} {path!r}"
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")
        if not self._plugin.single:
            raise PluginContractError(f"{where}: only a single plugin has routes")
        if self._plugin.id in KERNEL_PREFIXES:
            raise PluginContractError(f"{where}: /api/{self._plugin.id}/ is the kernel's")
        if not _PATH.fullmatch(path):
            raise PluginContractError(f"{where}: a path is lowercase segments joined by /")
        if route.timeout <= 0:
            raise PluginContractError(f"{where}: needs a positive timeout")
        if (method, path) in self._routes:
            raise PluginContractError(f"{where}: registered twice")
        self._routes[method, path] = route

    def find(self, method: Method, path: str) -> Route | None:
        return self._routes.get((method, path))

    def close(self) -> None:
        self._closed = True
        self._routes.clear()


class PluginRoutes:
    """The routes of every running single plugin, by plugin id."""

    def __init__(self, plugins: Sequence[Plugin]) -> None:
        self._singles = frozenset(p.id for p in plugins if p.single)
        self._serving: dict[str, ScopeRoutes] = {}

    def attach(self, plugin: str, routes: ScopeRoutes) -> None:
        self._serving[plugin] = routes

    def detach(self, plugin: str, routes: ScopeRoutes) -> None:
        if self._serving.get(plugin) is routes:
            del self._serving[plugin]

    async def call(
        self, plugin: str, method: Method, path: str, caller: RouteCaller, body: bytes
    ) -> BaseModel | None:
        """Run a route for `caller`. An error the handler raises that is not a
        `ShelterError` becomes `OperationFailed`."""
        routes = self._serving.get(plugin)
        if routes is None:
            if plugin in self._singles:
                raise ConnectionUnavailable(f"{plugin} is not running")
            raise NotFound(f"no route {method} /api/{plugin}/{path}")
        route = routes.find(method, path)
        if route is None:
            raise NotFound(f"no route {method} /api/{plugin}/{path}")
        if caller.role != "owner" and not route.guests:
            raise PermissionDenied(f"/api/{plugin}/{path} is for owners")
        parsed = _parse(route.body, body) if route.body is not None else None
        return await bounded(f"{plugin}/{path}", route.timeout, route.handler(caller, parsed))


def _parse(model: type[BaseModel], body: bytes) -> BaseModel:
    try:
        return model.model_validate_json(body or b"{}")
    except ValidationError as err:
        raise InvalidArguments(summarize(err, "body")) from None
