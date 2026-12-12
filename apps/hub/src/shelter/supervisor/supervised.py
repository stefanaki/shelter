import asyncio
import logging
from collections.abc import Awaitable, Callable, Mapping
from typing import Never, cast

from pydantic import JsonValue
from shelter_core import (
    Connection,
    OperationTimeout,
    Plugin,
    PluginContractError,
    Settings,
    describe_error,
)

from shelter.supervisor.backoff import Backoff
from shelter.supervisor.health import Health, connection_health
from shelter.supervisor.host import Host, HostParts
from shelter.tasks import Owned, cancelling
from shelter.validation import explain
from shelter.wire import RunStatus

log = logging.getLogger(__name__)

# Stores a connection's whole settings, secrets in clear (`Settings.stored()`).
type StoreSettings = Callable[[str, dict[str, JsonValue]], Awaitable[None]]


class Supervised:
    """`run` never raises: one connection's failure must not end the others' group."""

    def __init__(
        self,
        connection: str,
        plugin: Plugin,
        stored: Mapping[str, JsonValue],
        parts: HostParts,
        *,
        backoff: Backoff,
        store_settings: StoreSettings,
        changed: Callable[[str], None],
        health_changed: Callable[[str], None],
        next_start: Callable[[], int],
        group: asyncio.TaskGroup,
    ) -> None:
        self.id = connection
        self.plugin = plugin
        self.status: RunStatus = "stopped"
        # Why it is in `error`.
        self.problem: str | None = None
        self._stored = dict(stored)
        self._parts = parts
        self._backoff = backoff
        self._store_settings = store_settings
        self._changed = changed
        self._health_changed = health_changed
        self._next_start = next_start
        # The supervisor's: a save outlives the attempt that began it.
        self._group = group
        # When its last start began, by the hub's count: a lower one began earlier.
        self.began = -1
        # Validated from `stored` when `run` begins; a save replaces it.
        self._settings: Settings | None = None
        self._host: Host | None = None
        # Two saves at once would each start from the same settings.
        self._saving = asyncio.Lock()
        # Set by the supervisor, which runs `run` in its task group.
        self.task: asyncio.Task[None] | None = None

    def running(self) -> Connection[Settings] | None:
        if self.status != "running" or self._host is None or self._host.closed:
            return None
        return self._host.connection

    async def health(self) -> Health:
        return await connection_health(self.status, self.problem, self._host)

    async def saved(self) -> None:
        """Once a save under way has finished. After `run` has ended, no save begins."""
        async with self._saving:
            pass

    async def run(self) -> None:
        # Retrying does not fix stored settings; a change to them restarts it.
        try:
            self._settings = self.plugin.settings.model_validate(self._stored)
        except Exception as err:
            # A start that failed: its restored entities go offline.
            self._parts.registry.stopped(self.id)
            self._set("error", f"invalid settings: {explain(err, 'settings')}")
            return
        loop = asyncio.get_running_loop()
        attempt = 0
        try:
            while True:
                began = loop.time()
                # Only a run that lasted resets the backoff; a crash loop keeps backing off.
                if await self._attempt() and loop.time() - began >= self._backoff.max:
                    attempt = 0
                attempt += 1
                await asyncio.sleep(self._backoff.delay(attempt))
        finally:
            if self.status != "error":
                self._set("stopped")

    async def _attempt(self) -> bool:
        """Start the connection and run it until a task of it fails. True if it ran."""
        assert self._settings is not None
        self.began = self._next_start()
        self._set("starting")
        host: Host | None = None
        try:
            async with asyncio.TaskGroup() as tasks:
                host = self._host = Host(
                    self.id,
                    self.plugin,
                    self._settings,
                    self._parts,
                    tasks=tasks,
                    save_settings=self._save,
                    health_changed=lambda: self._health_changed(self.id),
                )
                await self._start(host.build())
                await host.sweep()
                self._parts.registry.started(self.id)
                self._set("running")
                await _forever()
        except Exception as err:
            if cancelling():
                # A task raised while the group cancelled it: this is a stop, not a crash.
                await self._close(host)
                self._set("stopped")
                raise asyncio.CancelledError from err
            ran = self.status == "running"
            problem = _problem(ran, err)
            await self._close(host)
            self._set("error", problem)
            log.warning("connection %s: %s", self.id, problem)
            return ran
        except asyncio.CancelledError:
            await self._close(host)
            self._set("stopped")
            raise

    async def _close(self, host: Host | None) -> None:
        # The status changes once the connection has stopped, and its entities are offline.
        try:
            if host is not None:
                await host.close()
        finally:
            self._host = None

    async def _start(self, connection: Connection[Settings]) -> None:
        timeout = self.plugin.start_timeout
        deadline = asyncio.timeout(timeout)
        try:
            async with deadline:
                await connection.start()
        except TimeoutError:
            if deadline.expired():
                raise OperationTimeout(f"start timed out after {timeout:g} s") from None
            raise

    async def _save(self, changes: Mapping[str, object]) -> Settings:
        """The connection's own change; its later attempts start with it too. A save under
        way finishes though its caller is cancelled, as a stop cancels an operation: a
        refreshed token must not be lost. `saved` waits for it."""
        saving = Owned(self._group, self._store(changes))
        try:
            await asyncio.shield(saving.task)
        except asyncio.CancelledError:
            saving.task.add_done_callback(lambda _: self._report(saving))
            raise
        return saving.result()

    def _report(self, saving: Owned[Settings]) -> None:
        """Nobody waits for this save any more, so its failure is logged."""
        if saving.task.cancelled():
            return
        try:
            saving.result()
        except Exception as err:
            log.warning("%s: saving its settings failed: %s", self.id, describe_error(err))

    async def _store(self, changes: Mapping[str, object]) -> Settings:
        async with self._saving:
            assert self._settings is not None
            current = self._settings
            try:
                new = type(current).model_validate(current.stored() | dict(changes))
            except Exception as err:
                problem = explain(err, "settings")
                raise PluginContractError(f"{self.id}: invalid settings: {problem}") from None
            await self._store_settings(self.id, new.stored())
            self._settings = new
            return new

    def _set(self, status: RunStatus, problem: str | None = None) -> None:
        changed = (self.status, self.problem) != (status, problem)
        self.status = status
        self.problem = problem
        if changed:
            self._changed(self.id)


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
        # `isinstance` leaves the group's type argument unknown.
        err = cast("BaseExceptionGroup[BaseException]", err).exceptions[0]
    return err
