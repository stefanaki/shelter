"""The supervisor: runs each connection in a scope, contains its crashes and retries it."""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path
from typing import Never, cast

import httpx
from pydantic import JsonValue
from shelter_core import (
    Entity,
    Locale,
    NotFound,
    OperationTimeout,
    Plugin,
    PluginContractError,
    Settings,
    describe_error,
)

from shelter.advanced import HubAccess, ScopeClients
from shelter.backoff import Backoff
from shelter.channels import Channels
from shelter.db import ConnectionKV, Database
from shelter.health import connection_health
from shelter.operations import Operations
from shelter.pages import ShownPage
from shelter.processes import ConnectionProcesses, NoProcesses, ProcessRunner
from shelter.routes import PluginRoutes
from shelter.scope import Scope
from shelter.state import State
from shelter.supervised import ConnectionStatus, Supervised
from shelter.validation import explain
from shelter.video import VideoRegistry
from shelter.wire import Health, RunStatus

log = logging.getLogger(__name__)

# Stores a connection's whole settings, secrets in clear (`Settings.stored()`).
type SaveSettings = Callable[[str, dict[str, JsonValue]], Awaitable[None]]


class Supervisor:
    def __init__(
        self,
        *,
        state: State,
        operations: Operations,
        http: httpx.AsyncClient,
        database: Database,
        save_settings: SaveSettings,
        channels: Channels,
        video: VideoRegistry,
        routes: PluginRoutes,
        files: Path,
        locale: Locale = "en",
        processes: ProcessRunner | None = None,
        backoff: Backoff | None = None,
    ) -> None:
        self._state = state
        self._locale: Locale = locale
        self._processes = processes or NoProcesses()
        self._channels = channels
        self._video = video
        self._routes = routes
        # In the runtime directory, so a test hub never writes the real hub's files.
        self._files = files
        self._operations = operations
        self._http = http
        self._database = database
        self._kv = ConnectionKV(database)
        self._save_settings = save_settings
        self._backoff = backoff or Backoff()
        self._supervised: dict[str, Supervised] = {}
        self._group: asyncio.TaskGroup | None = None
        self._listeners: list[Callable[[str], None]] = []

    def on_change(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Call `listener(connection)` when its status or its published entities change.
        Returns the remover."""
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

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
        supervised = Supervised(connection, plugin, dict(settings), dict(guests))
        self._supervised[connection] = supervised
        if self._group is not None:
            self._launch(supervised)

    async def stop(self, connection: str) -> None:
        """Stop `connection` and forget it. Returns once it has stopped and no save of its
        settings is under way."""
        supervised = self._supervised.get(connection)
        if supervised is None:
            return
        if supervised.task is not None:
            supervised.task.cancel()
            await asyncio.wait([supervised.task])
        # An operation may still be saving from its caller's task; it finishes first. The
        # closed scope refuses later saves.
        async with supervised.saving:
            pass
        # Kept until it has stopped, so a start of the same id before then is refused.
        if self._supervised.get(connection) is supervised:
            del self._supervised[connection]
            self._changed(connection)

    def connections(self) -> list[str]:
        return list(self._supervised)

    def entities(self, connection: str) -> list[Entity]:
        """The entities of its last published run; none once it is no longer supervised."""
        supervised = self._supervised.get(connection)
        if supervised is None or supervised.shown is None:
            return []
        return supervised.shown.entities.all()

    def pages(self, connection: str) -> tuple[ShownPage, ...]:
        """The pages of its last published run, as its entities."""
        supervised = self._supervised.get(connection)
        if supervised is None or supervised.shown is None:
            return ()
        return supervised.shown.pages

    def settled(self) -> bool:
        """Every connection has had its first start, or has stopped."""
        return all(s.settled for s in self._supervised.values())

    def status(self, connection: str) -> ConnectionStatus:
        supervised = self._get(connection)
        return ConnectionStatus(
            supervised.id, supervised.plugin.id, supervised.status, supervised.problem
        )

    async def health(self, connection: str) -> Health:
        supervised = self._get(connection)
        return await connection_health(supervised.status, supervised.problem, supervised.scope)

    def override_guests(self, connection: str, local_id: str, guests: bool | None) -> None:
        """The owner's guest visibility for an entity, now and on later attempts; None
        restores the plugin's."""
        supervised = self._supervised.get(connection)
        if supervised is None:
            return
        if guests is None:
            supervised.guests.pop(local_id, None)
        else:
            supervised.guests[local_id] = guests
        for scope in (supervised.scope, supervised.shown):
            if scope is not None:
                scope.entities.override(local_id, guests)
        self._changed(connection)

    def _get(self, connection: str) -> Supervised:
        try:
            return self._supervised[connection]
        except KeyError:
            raise NotFound(f"no connection {connection!r} is supervised") from None

    def _launch(self, supervised: Supervised) -> None:
        assert self._group is not None
        supervised.task = self._group.create_task(
            self._supervise(supervised), name=f"supervise:{supervised.id}"
        )

    async def _supervise(self, supervised: Supervised) -> None:
        """Never raises: one connection's failure must not end the others' group."""
        # Retrying does not fix stored settings; a change to them restarts it.
        try:
            supervised.settings = supervised.plugin.settings.model_validate(supervised.stored)
        except Exception as err:
            self._set(supervised, "error", f"invalid settings: {explain(err, 'settings')}")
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

    async def _attempt(self, supervised: Supervised) -> bool:
        """Start the connection and run it until a spawned task fails. True if it ran."""
        assert supervised.settings is not None
        self._set(supervised, "starting")
        supervised.scope = None
        scope: Scope | None = None
        try:
            async with asyncio.TaskGroup() as tasks:
                scope = supervised.scope = Scope(
                    connection=supervised.id,
                    locale=self._locale,
                    plugin=supervised.plugin,
                    settings=supervised.settings,
                    state=self._state,
                    operations=self._operations,
                    http=self._http,
                    store=self._kv.store(supervised.id),
                    database=self._database,
                    tasks=tasks,
                    save_settings=lambda changes: self._save(supervised, changes),
                    guests=supervised.guests,
                    changed=lambda: self._changed(supervised.id),
                    hub=HubAccess(
                        supervised.id,
                        state=self._state,
                        operations=self._operations,
                        topology=self,
                    ),
                    clients=ScopeClients(supervised.id, self._channels),
                    processes=ConnectionProcesses(
                        self._processes, supervised.id, self._files / supervised.id
                    ),
                    video=self._video,
                    routes=self._routes,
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
                await _sweep(scope)
                scope.publish()
                supervised.shown = scope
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

    async def _save(self, supervised: Supervised, changes: Mapping[str, object]) -> Settings:
        """A connection's own settings change; later attempts start with it too."""
        async with supervised.saving:
            assert supervised.settings is not None
            current = supervised.settings
            try:
                new = type(current).model_validate(current.stored() | dict(changes))
            except Exception as err:
                problem = explain(err, "settings")
                raise PluginContractError(f"{supervised.id}: invalid settings: {problem}") from None
            await self._save_settings(supervised.id, new.stored())
            supervised.settings = new
            supervised.stored = new.stored()
            return new

    def _set(self, supervised: Supervised, status: RunStatus, problem: str | None = None) -> None:
        changed = (supervised.status, supervised.problem) != (status, problem)
        supervised.status = status
        supervised.problem = problem
        supervised.settled = supervised.settled or status != "starting"
        if changed:
            self._changed(supervised.id)

    def _changed(self, connection: str) -> None:
        for listener in list(self._listeners):
            try:
                listener(connection)
            except Exception:
                log.exception("connection listener failed on %s", connection)


async def _sweep(scope: Scope) -> None:
    """Stop the processes its start no longer asks for. A failure does not stop it."""
    try:
        await scope.processes.sweep()
    except Exception as err:
        scope.log.warning("stopping old processes failed: %s", describe_error(err))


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
