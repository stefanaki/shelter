import logging
from collections.abc import Awaitable, Callable, Coroutine, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

import httpx
from pydantic import BaseModel, JsonValue
from shelter_core import (
    Caller,
    Catalog,
    ChannelHandler,
    Clients,
    Collection,
    Entity,
    EntityInfo,
    EntityState,
    Event,
    Locale,
    ProcessState,
    PublicHandler,
    ReportedStatus,
    Role,
    RouteHandler,
    Settings,
    State,
    Watcher,
)


@dataclass(frozen=True, slots=True)
class Route:
    handler: RouteHandler
    guests: bool
    timeout: float


@dataclass(frozen=True, slots=True)
class PublicRoute:
    handler: PublicHandler
    timeout: float


class MemoryStore:
    def __init__(self) -> None:
        self.data: dict[str, JsonValue] = {}

    async def get(self, key: str) -> JsonValue:
        return self.data.get(key)

    async def set(self, key: str, value: JsonValue) -> None:
        self.data[key] = value

    async def delete(self, key: str) -> None:
        self.data.pop(key, None)

    def collection[M: BaseModel](self, name: str, model: type[M]) -> Collection[M]:
        raise NotImplementedError


class Programs:
    def __init__(self) -> None:
        self.directory = Path("/run/test")
        self.data_directory = Path("/var/test")
        self.ensured: list[str] = []

    async def ensure(
        self,
        name: str,
        argv: Sequence[str],
        *,
        env: Mapping[str, str] | None = None,
        fatal_exit_codes: Mapping[int, str] | None = None,
        restart_seconds: float = 5.0,
    ) -> ProcessState:
        self.ensured.append(name)
        return ProcessState(name, "running")

    def keep(self, name: str) -> None: ...


class Home:
    """The hub door, with only what core's helpers use."""

    def __init__(self, public_url: str | None) -> None:
        self.public_url = public_url

    @property
    def catalog(self) -> Catalog:
        raise NotImplementedError

    @property
    def clients(self) -> Clients:
        raise NotImplementedError

    def state(self, entity_id: str) -> EntityState | None:
        raise NotImplementedError

    def entities(self, type: type[Entity[State]] | None = None) -> list[EntityInfo]:
        raise NotImplementedError

    def sees(self, role: Role, entity_id: str) -> bool:
        raise NotImplementedError

    def get[E: Entity[State]](
        self, type: type[E], entity_id: str, *, timeout: float | None = None
    ) -> E:
        raise NotImplementedError

    def all[E: Entity[State]](self, type: type[E]) -> list[E]:
        raise NotImplementedError

    def watch(
        self,
        watcher: Watcher,
        *,
        type: type[Entity[State]] | None = None,
        entity: str | None = None,
    ) -> Callable[[], None]:
        raise NotImplementedError

    async def call(
        self,
        target: str,
        op: str,
        args: Mapping[str, JsonValue] | None = None,
        *,
        caller: Caller | None = None,
        confirmed: bool = False,
    ) -> object:
        raise NotImplementedError


class Host[S: Settings]:
    """The hub's side of one connection: it records what the connection asks of it."""

    def __init__(
        self, settings: S, *, id: str = "box", public_url: str | None = "https://hub.example"
    ) -> None:
        self.id = id
        self.settings = settings
        self.locale: Locale = "el"
        self.log = logging.getLogger(f"test.{id}")
        # Only its identity is checked; the transport keeps it off the network.
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(500)))
        self.store = MemoryStore()
        self.processes = Programs()
        self.hub = Home(public_url)
        self.entities: dict[str, Entity[State]] = {}
        self.reported: list[tuple[str, State | None, ReportedStatus]] = []
        self.jobs: list[tuple[float, Callable[[], Awaitable[None]], bool]] = []
        self.spawned: list[Coroutine[object, object, None]] = []
        self.saved: list[Mapping[str, object]] = []
        self.channels: dict[str, ChannelHandler] = {}
        self.routes: dict[str, Route] = {}
        self.public_routes: dict[str, PublicRoute] = {}

    def add(self, entity: Entity[State]) -> None:
        self.entities[entity.local_id] = entity
        entity.attach(self.id, self)

    def remove(self, local_id: str) -> None:
        self.entities.pop(local_id).detach()

    def state_changed(self, entity_id: str, state: State | None, status: ReportedStatus) -> None:
        self.reported.append((entity_id, state, status))

    def event_emitted(self, entity_id: str, event: Event) -> None: ...

    def every(self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool) -> None:
        self.jobs.append((seconds, job, now))

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        self.spawned.append(coro)

    async def save_settings(self, changes: Mapping[str, object]) -> None:
        self.saved.append(changes)
        self.settings = type(self.settings).model_validate(
            {**self.settings.model_dump(), **changes}
        )

    def channel(self, name: str, handler: ChannelHandler) -> str:
        self.channels[name] = handler
        return f"{self.id}.{name}"

    def route(self, path: str, handler: RouteHandler, *, guests: bool, timeout: float) -> None:
        self.routes[path] = Route(handler, guests, timeout)

    def public_route(self, path: str, handler: PublicHandler, *, timeout: float) -> None:
        self.public_routes[path] = PublicRoute(handler, timeout)
