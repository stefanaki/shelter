"""The supervisor: runs each connection in a scope, contains its crashes and retries it."""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Literal, Never, cast

import httpx
from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError
from shelter_core import (
    NotFound,
    OperationTimeout,
    Plugin,
    PluginContractError,
    Settings,
    describe_error,
)

from shelter.db import ConnectionKV
from shelter.operations import Operations
from shelter.scope import Scope
from shelter.state import State
from shelter.validation import summarize

log = logging.getLogger(__name__)

# Health is asked for while a client waits; a slow check reports as failed.
HEALTH_TIMEOUT = 5.0

type Status = Literal["starting", "running", "error", "stopped"]
# Stores a connection's whole settings, secrets in clear (`Settings.stored()`).
type SaveSettings = Callable[[str, dict[str, JsonValue]], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class Backoff:
    """Restart delays: base, 2·base, 4·base, … up to max."""

    base: float = 2.0
    max: float = 300.0

    def delay(self, attempt: int) -> float:
        # The exponent is capped: a float overflows at 2 ** 1024 (days of failures).
        return min(self.base * 2 ** min(max(attempt - 1, 0), 32), self.max)


@dataclass(frozen=True, slots=True)
class ConnectionStatus:
    id: str
    plugin: str
    status: Status
    # Why it is in `error`.
    problem: str | None = None


class Health(BaseModel):
    model_config = ConfigDict(frozen=True)

    level: Literal["ok", "degraded", "error"]
    problem: str | None = None


class _Supervised:
    """One connection the supervisor runs, across its attempts."""

    def __init__(
        self, connection: str, plugin: Plugin, stored: dict[str, JsonValue], guests: dict[str, bool]
    ) -> None:
        self.id = connection
        self.plugin = plugin
        self.stored = stored
        self.guests = guests
        self.status: Status = "stopped"
        self.problem: str | None = None
        # Validated from `stored` when supervision begins; `save_settings` replaces it.
        self.settings: Settings | None = None
        self.scope: Scope | None = None
        self.task: asyncio.Task[None] | None = None
        # Two saves at once would each start from the same settings.
        self.saving = asyncio.Lock()


class Supervisor:
    def __init__(
        self,
        *,
        state: State,
        operations: Operations,
        http: httpx.AsyncClient,
        kv: ConnectionKV,
        save_settings: SaveSettings,
        backoff: Backoff | None = None,
    ) -> None:
        self._state = state
        self._operations = operations
        self._http = http
        self._kv = kv
        self._save_settings = save_settings
        self._backoff = backoff or Backoff()
        self._supervised: dict[str, _Supervised] = {}
        self._group: asyncio.TaskGroup | None = None

    async def run(self) -> None:
        """Supervise until cancelled, then stop every connection. Connections given to
        `start` before `run` start now."""
        async with asyncio.TaskGroup() as group:
            self._group = group
            try:
                for supervised in self._supervised.values():
                    self._launch(supervised)
                await _forever()
            finally:
                self._group = None

    def start(
        self,
        connection: str,
        plugin: Plugin,
        settings: Mapping[str, JsonValue],
        guests: Mapping[str, bool],
    ) -> None:
        """Run `connection` until `stop`. `settings` are as stored; `guests` are the owner's
        visibility overrides by local id. Starting one twice is a programming error."""
        if connection in self._supervised:
            raise RuntimeError(f"connection {connection!r} is already supervised")
        supervised = _Supervised(connection, plugin, dict(settings), dict(guests))
        self._supervised[connection] = supervised
        if self._group is not None:
            self._launch(supervised)

    async def stop(self, connection: str) -> None:
        """Stop `connection` and forget it. Returns once it has stopped."""
        supervised = self._supervised.get(connection)
        if supervised is not None and supervised.task is not None:
            supervised.task.cancel()
            await asyncio.wait([supervised.task])
        # Kept until it has stopped, so a start of the same id before then is refused.
        if self._supervised.get(connection) is supervised:
            del self._supervised[connection]

    def status(self, connection: str) -> ConnectionStatus:
        supervised = self._get(connection)
        return ConnectionStatus(
            supervised.id, supervised.plugin.id, supervised.status, supervised.problem
        )

    async def health(self, connection: str) -> Health:
        """The one place a connection's health is decided."""
        supervised = self._get(connection)
        scope = supervised.scope
        if supervised.status != "running" or scope is None:
            return Health(level="error", problem=supervised.problem or supervised.status)
        if failing := scope.failing:
            return Health(level="degraded", problem="; ".join(failing))
        try:
            async with asyncio.timeout(HEALTH_TIMEOUT):
                problem = await scope.instance.health()
        except Exception as err:
            return Health(level="error", problem=f"health check failed: {describe_error(err)}")
        if problem is not None:
            return Health(level="degraded", problem=problem)
        return Health(level="ok")

    def _get(self, connection: str) -> _Supervised:
        try:
            return self._supervised[connection]
        except KeyError:
            raise NotFound(f"no connection {connection!r} is supervised") from None

    def _launch(self, supervised: _Supervised) -> None:
        assert self._group is not None
        supervised.task = self._group.create_task(
            self._supervise(supervised), name=f"supervise:{supervised.id}"
        )

    async def _supervise(self, supervised: _Supervised) -> None:
        """Never raises: one connection's failure must not end the others' group."""
        # Retrying does not fix stored settings; a change to them restarts it.
        try:
            supervised.settings = supervised.plugin.settings.model_validate(supervised.stored)
        except ValidationError as err:
            self._set(supervised, "error", f"invalid settings: {summarize(err, 'settings')}")
            return
        except Exception as err:
            # A plugin's validator may raise more than ValueError.
            self._set(supervised, "error", f"invalid settings: {describe_error(err)}")
            return
        loop = asyncio.get_running_loop()
        attempt = 0
        try:
            while True:
                began = loop.time()
                # Only a run that lasted resets the backoff; a crash loop keeps backing off.
                if await self._attempt(supervised) and loop.time() - began >= self._backoff.max:
                    attempt = 0
                attempt += 1
                await asyncio.sleep(self._backoff.delay(attempt))
        finally:
            if supervised.status != "error":
                self._set(supervised, "stopped")

    async def _attempt(self, supervised: _Supervised) -> bool:
        """Start the connection and run it until a spawned task fails. True if it ran."""
        assert supervised.settings is not None
        self._set(supervised, "starting")
        supervised.scope = None
        scope: Scope | None = None
        try:
            async with asyncio.TaskGroup() as tasks:
                scope = supervised.scope = Scope(
                    connection=supervised.id,
                    plugin=supervised.plugin,
                    settings=supervised.settings,
                    state=self._state,
                    operations=self._operations,
                    http=self._http,
                    store=self._kv.store(supervised.id),
                    tasks=tasks,
                    save_settings=lambda changes: self._save(supervised, changes),
                    guests=supervised.guests,
                )
                timeout = supervised.plugin.start_timeout
                deadline = asyncio.timeout(timeout)
                try:
                    async with deadline:
                        await scope.instance.start()
                except TimeoutError:
                    if deadline.expired():
                        raise OperationTimeout(f"start timed out after {timeout} s") from None
                    raise
                scope.publish()
                self._set(supervised, "running")
                await _forever()
        except Exception as err:
            ran = supervised.status == "running"
            # Before `close`, so nothing treats the closing connection as running.
            self._set(supervised, "error", _problem(ran, err))
            log.warning("connection %s: %s", supervised.id, supervised.problem)
            return ran
        except asyncio.CancelledError:
            self._set(supervised, "stopped")
            raise
        finally:
            if scope is not None:
                await scope.close()

    async def _save(self, supervised: _Supervised, changes: Mapping[str, object]) -> Settings:
        """A connection's own settings change; later attempts start with it too."""
        async with supervised.saving:
            assert supervised.settings is not None
            current = supervised.settings
            try:
                new = type(current).model_validate(current.stored() | dict(changes))
            except ValidationError as err:
                problem = summarize(err, "settings")
                raise PluginContractError(f"{supervised.id}: invalid settings: {problem}") from None
            except Exception as err:
                problem = describe_error(err)
                raise PluginContractError(f"{supervised.id}: invalid settings: {problem}") from None
            await self._save_settings(supervised.id, new.stored())
            supervised.settings = new
            supervised.stored = new.stored()
            return new

    def _set(self, supervised: _Supervised, status: Status, problem: str | None = None) -> None:
        supervised.status = status
        supervised.problem = problem


async def _forever() -> Never:
    """Until cancelled."""
    await asyncio.get_running_loop().create_future()
    raise AssertionError("unreachable")


def _problem(ran: bool, err: Exception) -> str:
    message = describe_error(_leaf(err))
    return f"crashed: {message}" if ran else message


def _leaf(err: BaseException) -> BaseException:
    """The first error inside the task groups' exception groups."""
    while isinstance(err, BaseExceptionGroup):
        err = cast("BaseExceptionGroup[BaseException]", err).exceptions[0]
    return err
