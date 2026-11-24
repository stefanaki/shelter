"""Connection: one running use of a plugin, and the kernel's side of it."""

import logging
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Coroutine, Mapping
from typing import Generic, Literal, Protocol, TypeVar

import httpx

from shelter_core.channels import ChannelHandler
from shelter_core.entities import Entity
from shelter_core.hub import Hub
from shelter_core.processes import Processes
from shelter_core.routes import ROUTE_TIMEOUT, PublicHandler, RouteHandler
from shelter_core.settings import Settings
from shelter_core.state import State
from shelter_core.store import Store

# The languages the hub and its clients speak.
type Locale = Literal["en", "el"]
type Job = Callable[[], Awaitable[None]]


class ConnectionHost[S: Settings](Protocol):
    """What the kernel gives one connection. `Connection` documents each member."""

    @property
    def id(self) -> str: ...
    @property
    def settings(self) -> S: ...
    @property
    def locale(self) -> Locale: ...
    @property
    def log(self) -> logging.Logger: ...
    @property
    def http(self) -> httpx.AsyncClient: ...
    @property
    def entities(self) -> Mapping[str, Entity[State]]: ...
    @property
    def store(self) -> Store: ...
    @property
    def processes(self) -> Processes: ...
    @property
    def hub(self) -> Hub: ...

    def add(self, entity: Entity[State]) -> None: ...
    def remove(self, local_id: str) -> None: ...
    def every(self, seconds: float, job: Job, *, now: bool) -> None: ...
    def spawn(self, coro: Coroutine[object, object, None]) -> None: ...
    async def save_settings(self, changes: Mapping[str, object]) -> None: ...
    def channel(self, name: str, handler: ChannelHandler) -> str: ...
    def route(self, path: str, handler: RouteHandler, *, guests: bool, timeout: float) -> None: ...
    def public_route(self, path: str, handler: PublicHandler, *, timeout: float) -> None: ...


# Covariant, so a `type[Connection[TapoSettings]]` is a `type[Connection[Settings]]`.
S = TypeVar("S", bound=Settings, covariant=True)


class Connection(ABC, Generic[S]):  # noqa: UP046 (PEP 695 syntax cannot declare variance)
    """Base class of a plugin's connection: `class Tapo(Connection[TapoSettings])`. Its
    `@action` and `@query` methods are the operations `<plugin id>.<method>`. Everything it
    may use is ready in `__init__`. The kernel builds it again for each start."""

    def __init__(self, host: ConnectionHost[S]) -> None:
        self._host = host

    @property
    def id(self) -> str:
        return self._host.id

    @property
    def settings(self) -> S:
        return self._host.settings

    @property
    def locale(self) -> Locale:
        """The hub's language, for text the connection writes into states."""
        return self._host.locale

    @property
    def log(self) -> logging.Logger:
        return self._host.log

    @property
    def http(self) -> httpx.AsyncClient:
        """The hub's shared HTTP client."""
        return self._host.http

    @property
    def entities(self) -> Mapping[str, Entity[State]]:
        """Its entities, by local id."""
        return self._host.entities

    @property
    def store(self) -> Store:
        return self._host.store

    @property
    def processes(self) -> Processes:
        """Programs that outlive the hub, as systemd user units (§5.6)."""
        return self._host.processes

    @property
    def hub(self) -> Hub:
        """The rest of the home (§4.4)."""
        return self._host.hub

    def add[E: Entity[State]](self, entity: E) -> E:
        """Add an entity of one of its plugin's `types`. Its state reaches clients from now
        on."""
        self._host.add(entity)
        return entity

    def remove(self, local_id: str) -> None:
        self._host.remove(local_id)

    def every(self, seconds: float, job: Job, *, now: bool = True) -> None:
        """Run `job` every `seconds`, first at once or, with `now=False`, after `seconds`.
        A failure makes health `degraded`; the job keeps running."""
        self._host.every(seconds, job, now=now)

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        """Run a long-lived loop. If it raises, the connection has crashed."""
        self._host.spawn(coro)

    async def save_settings(self, **changes: object) -> None:
        """Store changed settings, e.g. a refreshed token. `settings` has them at once."""
        await self._host.save_settings(changes)

    def channel(self, name: str, handler: ChannelHandler) -> str:
        """Handle the channel `<connection id>.<name>` (§4.5) until the connection stops.
        Returns that channel id, which `client.send` takes."""
        return self._host.channel(name, handler)

    def route(
        self,
        path: str,
        handler: RouteHandler,
        *,
        guests: bool = False,
        timeout: float = ROUTE_TIMEOUT,
    ) -> None:
        """Serve GET `/c/<connection id>/<path>` (§4.5) to paired clients until the
        connection stops.

        `path` is lowercase segments (`a-z`, `0-9`, `_`, `-`, `.`) joined by `/`. A segment
        `{name}` takes any one segment; a last segment `{name:path}` takes the rest. A route
        is for owners unless it says `guests`. `timeout` bounds the handler until it
        returns its response.
        """
        self._host.route(path, handler, guests=guests, timeout=timeout)

    def public_route(
        self, path: str, handler: PublicHandler, *, timeout: float = ROUTE_TIMEOUT
    ) -> None:
        """Serve `path` as `route` does, also to a request without a token (an OAuth
        redirect). Its handler checks its own state."""
        self._host.public_route(path, handler, timeout=timeout)

    @abstractmethod
    async def start(self) -> None:
        """Connect and add entities. Raise to fail; the hub retries with backoff."""

    async def stop(self) -> None:
        """Release what `start` took. Background work is cancelled by the hub."""

    async def health(self) -> str | None:
        """A problem to show in health, if any."""
        return None
