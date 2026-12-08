"""A running supervisor on a temporary database, for the hub's tests. The registry, the
operations, the store and the paired clients are real; doubles stand at the edges only:
HTTP and the user manager."""

import asyncio
import time
from collections.abc import AsyncGenerator, Awaitable, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

import httpx
from pydantic import JsonValue
from shelter.auth import PairedClients
from shelter.config import HubSettings
from shelter.db import ClientRows, ConnectionRows, Database, Stores
from shelter.operations import Operations
from shelter.processes import ProcessRunner
from shelter.registry import Registry
from shelter.supervisor import Backoff, Health, Supervisor
from shelter.uis import UiLocator
from shelter.wire import RunStatus
from shelter_core import Caller, Connection, Plugin, Settings, Store

OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "visitor")
WAIT = 2.0
# Restarts at once, so a test of a crash does not wait.
QUICK = Backoff(base=0.01, max=0.01)


@dataclass(frozen=True, slots=True)
class SupervisedHub:
    supervisor: Supervisor
    registry: Registry
    clients: PairedClients
    database: Database

    @property
    def operations(self) -> Operations:
        return self.supervisor.operations

    @property
    def rows(self) -> ConnectionRows:
        return ConnectionRows(self.database, time.time)

    def store(self, connection: str) -> Store:
        return Stores(self.database, time.time).store(connection)

    async def call(
        self,
        target: str,
        op: str,
        args: dict[str, JsonValue] | None = None,
        caller: Caller = OWNER,
        *,
        confirmed: bool = False,
    ) -> object:
        return await self.operations.call(target, op, args or {}, caller, confirmed=confirmed)

    async def start[C: Connection[Settings]](self, plugin: str, connection: str, cls: type[C]) -> C:
        """Add a connection of `plugin` and wait until it runs."""
        await self.supervisor.add(plugin, {}, connection=connection)
        await self.until_status(connection, "running")
        return self.running(connection, cls)

    def running[C: Connection[Settings]](self, connection: str, cls: type[C]) -> C:
        found = self.supervisor.running(connection)
        assert isinstance(found, cls), f"{connection} is not running"
        return found

    async def status(self, connection: str) -> RunStatus:
        return (await self.supervisor.get(connection)).status

    async def until_status(self, connection: str, status: RunStatus) -> None:
        async def reached() -> bool:
            return await self.status(connection) == status

        await until(reached)

    async def until_health(self, connection: str, check: Callable[[Health], bool]) -> Health:
        found: list[Health] = []

        async def healthy() -> bool:
            found[:] = [await self.supervisor.health(connection)]
            return check(found[0])

        await until(healthy)
        return found[0]


async def until(check: Callable[[], Awaitable[bool]]) -> None:
    # Polls: health has no change event to wait on.
    async with asyncio.timeout(WAIT):
        while not await check():  # noqa: ASYNC110
            await asyncio.sleep(0.005)


@asynccontextmanager
async def supervising(
    tmp_path: Path,
    plugins: Sequence[Plugin],
    *,
    runner: ProcessRunner | None = None,
    backoff: Backoff = QUICK,
    public_url: str | None = None,
    locate_ui: UiLocator | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> AsyncGenerator[SupervisedHub]:
    """A supervisor that runs until the block exits. Entered again with the same `tmp_path`,
    it is the hub restarted on the same database. No plugin has a UI unless `locate_ui`
    finds one. The connections' HTTP goes to `transport`; without one, every request gets
    500."""
    database = await Database.open(tmp_path / "shelter.db")
    registry = Registry(time.time)
    clients = PairedClients(ClientRows(database), time.time)
    await clients.load()
    transport = transport or httpx.MockTransport(lambda _: httpx.Response(500))
    try:
        async with httpx.AsyncClient(transport=transport) as http:
            supervisor = Supervisor(
                plugins,
                database,
                registry,
                clients,
                http,
                clock=time.time,
                hub=HubSettings(public_url=public_url),
                processes_dir=tmp_path / "run" / "processes",
                processes_data_dir=tmp_path / "data" / "processes",
                runner=runner,
                backoff=backoff,
                locate_ui=locate_ui or (lambda _: None),
            )
            async with supervisor.supervising():
                yield SupervisedHub(supervisor, registry, clients, database)
    finally:
        await database.close()
