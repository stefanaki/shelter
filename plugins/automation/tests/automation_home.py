"""A hub for the automations plugin's tests: a running automations connection, the notes plugin
as the home it acts on, and a clock the tests move on."""

import asyncio
from collections.abc import AsyncGenerator, Callable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, tzinfo
from pathlib import Path
from typing import Any

import httpx
from live import NOTES, NoteState
from pydantic import ConfigDict, JsonValue, TypeAdapter
from shelter.wire import RunStatus
from shelter_automation.connection import Automations
from shelter_automation.entities import Automation, AutomationState
from shelter_automation.runs import Run
from shelter_core import Caller, Plugin
from supervision import OWNER, Kernel, supervising

WAIT = 2.0
# Checks that a result is a list of runs and types it so.
RUNS = TypeAdapter(list[Run], config=ConfigDict(strict=True))
START = 1_800_000_000.0


class Clock:
    """The connection's time. `to` moves it on by a tick of the minute ticker and returns
    once that tick is handled; without one, the ticker waits."""

    def __init__(self, start: float = START) -> None:
        self.now = start
        self._minutes: asyncio.Queue[float] = asyncio.Queue()
        self._ticking = False

    async def next_minute(self) -> None:
        if self._ticking:
            self._minutes.task_done()
        self.now = await self._minutes.get()
        self._ticking = True

    async def to(self, at: datetime) -> None:
        await self._minutes.put(at.timestamp())
        await self._minutes.join()


def automations(clock: Clock, *, tz: tzinfo | None, run_seconds: float) -> Plugin:
    class Clocked(Automations):
        def now(self) -> float:
            return clock.now

        async def next_minute(self) -> None:
            await clock.next_minute()

    Clocked.tz = tz
    Clocked.run_seconds = run_seconds
    return Plugin("automation", "Automations", Clocked, types=[Automation])


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


@dataclass(frozen=True, slots=True)
class Home:
    kernel: Kernel
    clock: Clock

    async def save(self, **args: Any) -> str:
        saved = await self.call("automation", "automation.save", **args)
        assert isinstance(saved, str)
        return saved

    async def run(self, automation: str, caller: Caller = OWNER) -> Run:
        done = await self.kernel.call(automation, "automation.automation.run", {}, caller)
        assert isinstance(done, Run)
        return done

    async def runs(self, automation: str) -> list[Run]:
        return RUNS.validate_python(await self.call(automation, "automation.automation.runs"))

    async def enable(self, automation: str, enabled: bool) -> None:
        await self.call(automation, "automation.automation.enable", enabled=enabled)

    async def delete(self, automation: str) -> None:
        await self.call(automation, "automation.automation.delete")

    async def call(self, target: str, op: str, **args: JsonValue) -> object:
        """As an owner who confirmed it."""
        return await self.kernel.call(target, op, args, confirmed=True)

    def value(self, entity: str) -> AutomationState:
        state = self.kernel.registry.state(entity)
        assert state is not None
        assert isinstance(state.value, AutomationState)
        return state.value

    def note(self, entity: str) -> str:
        state = self.kernel.registry.state(entity)
        assert state is not None
        assert isinstance(state.value, NoteState)
        return state.value.text

    async def set_enabled(self, connection: str, enabled: bool) -> None:
        await self.kernel.supervisor.set_enabled(connection, enabled)
        status: RunStatus = "running" if enabled else "stopped"
        await self.kernel.until_status(connection, status)

    async def causes(self, automation: str, expected: int) -> list[str]:
        """The causes of its recorded runs, oldest first, once `expected` are recorded and any
        run under way has been recorded too."""

        async def recorded() -> list[str]:
            return [run.cause for run in reversed(await self.runs(automation))]

        async with asyncio.timeout(WAIT):
            while len(await recorded()) < expected:  # noqa: ASYNC110
                await asyncio.sleep(0.01)
        # Time for a run that should not happen to start and be recorded.
        await asyncio.sleep(0.05)
        await until(lambda: not self.value(automation).running)
        await asyncio.sleep(0.05)
        return await recorded()


@asynccontextmanager
async def serve(
    tmp_path: Path,
    *,
    clock: Clock | None = None,
    tz: tzinfo | None = None,
    run_seconds: float = Automations.run_seconds,
    plugins: Sequence[Plugin] = (),
    transport: httpx.AsyncBaseTransport | None = None,
    **settings: JsonValue,
) -> AsyncGenerator[Home]:
    """A hub with a notes and an automations connection. Entered again with the same
    `tmp_path`, it is the hub restarted, and the connections it keeps start again. The
    connections' HTTP goes to `transport`."""
    clock = clock or Clock()
    plugin = automations(clock, tz=tz, run_seconds=run_seconds)
    async with supervising(tmp_path, [NOTES, plugin, *plugins], transport=transport) as kernel:
        kept = {connection.id for connection in await kernel.supervisor.list()}
        for connection, connection_settings in (("notes", {}), ("automation", settings)):
            if connection not in kept:
                await kernel.supervisor.add(connection, connection_settings)
            await kernel.until_status(connection, "running")
        yield Home(kernel, clock)
