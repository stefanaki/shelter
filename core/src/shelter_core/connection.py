"""Connection: one running use of a plugin, and the members the kernel gives it."""

import logging
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping, Sequence
from typing import Generic, Protocol, TypeVar, cast

import httpx
from pydantic import JsonValue

from shelter_core.entities import Entity, EntityType
from shelter_core.hub import Clients, Hub
from shelter_core.pages import Locale, Page
from shelter_core.processes import Processes
from shelter_core.routes import Routes
from shelter_core.settings import Settings
from shelter_core.video import Streams


class Store(Protocol):
    """Key-value storage scoped to one connection, persisted by the hub."""

    async def get(self, key: str) -> JsonValue: ...
    async def set(self, key: str, value: JsonValue) -> None: ...
    async def delete(self, key: str) -> None: ...


class EntityHandle[T: EntityType](Protocol):
    """A connection's own entity: its registration and its value."""

    @property
    def entity(self) -> Entity: ...

    def set(self, value: T) -> None:
        """Replace the value. An equal value does nothing."""
        ...

    def update(self, **changes: object) -> None:
        """Merge `changes` into the value; the result is validated."""
        ...

    def offline(self) -> None:
        """Mark the entity unreachable."""
        ...


class Entities(Protocol):
    """A connection's entities, by local id."""

    def add[T: EntityType](
        self,
        local_id: str,
        type: type[T],
        name: str,
        *,
        capabilities: Iterable[str] = (),
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
        ranges: Mapping[str, tuple[int, int]] | None = None,
    ) -> EntityHandle[T]: ...

    def __getitem__(self, local_id: str) -> EntityHandle[EntityType]: ...

    def remove(self, local_id: str) -> None: ...


class Scope(Protocol):
    """What the kernel gives one connection. The kernel's scope implements it."""

    @property
    def connection(self) -> str: ...
    @property
    def locale(self) -> Locale: ...
    @property
    def log(self) -> logging.Logger: ...
    @property
    def http(self) -> httpx.AsyncClient: ...
    @property
    def store(self) -> Store: ...
    @property
    def entities(self) -> Entities: ...
    @property
    def hub(self) -> Hub: ...
    @property
    def clients(self) -> Clients: ...
    @property
    def processes(self) -> Processes: ...
    @property
    def streams(self) -> Streams: ...
    @property
    def routes(self) -> Routes: ...

    def every(
        self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
    ) -> None: ...
    def spawn(self, coro: Coroutine[object, object, None]) -> None: ...
    async def save_settings(self, changes: Mapping[str, object]) -> Settings:
        """Validate `changes` merged into the settings, store them and return the result."""
        ...


# Covariant, so a `type[Connection[TapoSettings]]` is a `type[Connection[Settings]]`.
S = TypeVar("S", bound=Settings, covariant=True)


class Connection(ABC, Generic[S]):  # noqa: UP046 (PEP 695 syntax cannot declare variance)
    """Base class of a plugin's connection. Everything it may use is ready in `__init__`."""

    def __init__(self, scope: Scope, settings: S) -> None:
        self._scope = scope
        self._settings = settings

    @property
    def id(self) -> str:
        return self._scope.connection

    @property
    def settings(self) -> S:
        return self._settings

    @property
    def locale(self) -> Locale:
        """The hub's language, for text the connection writes into values."""
        return self._scope.locale

    @property
    def log(self) -> logging.Logger:
        return self._scope.log

    @property
    def http(self) -> httpx.AsyncClient:
        """The hub's shared HTTP client."""
        return self._scope.http

    @property
    def store(self) -> Store:
        return self._scope.store

    @property
    def entities(self) -> Entities:
        return self._scope.entities

    @property
    def hub(self) -> Hub:
        """Other connections' entities, any operation, sources' streams (§4.7)."""
        return self._scope.hub

    @property
    def clients(self) -> Clients:
        """Client channels (§4.7)."""
        return self._scope.clients

    @property
    def processes(self) -> Processes:
        """Programs that outlive the hub, as systemd user units (§5.6)."""
        return self._scope.processes

    @property
    def streams(self) -> Streams:
        """Live video (§5.7)."""
        return self._scope.streams

    @property
    def routes(self) -> Routes:
        """HTTP routes under `/api/<plugin>/`, for a single plugin only (§4.7)."""
        return self._scope.routes

    def every(
        self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
    ) -> None:
        """Run `job` every `seconds`, first at once or, with `now=False`, after `seconds`.
        A failure makes health `degraded`; the job keeps running."""
        self._scope.every(seconds, job, now=now)

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        """Run a long-lived loop. If it raises, the connection has crashed."""
        self._scope.spawn(coro)

    async def save_settings(self, **changes: object) -> None:
        """Store changed settings, e.g. a refreshed OAuth token. `settings` has them at once."""
        # The scope validates with this connection's own settings model.
        self._settings = cast(S, await self._scope.save_settings(changes))

    @abstractmethod
    async def start(self) -> None:
        """Connect and add entities. Raise to fail; the hub retries with backoff."""

    async def stop(self) -> None:
        """Release what `start` took. Background work is cancelled by the hub."""

    async def health(self) -> str | None:
        """A problem to show in health, if any."""
        return None

    def pages(self) -> Sequence[Page]:
        """Its pages (§4.5). Read when it starts and again when its entities change."""
        return ()
