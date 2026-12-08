import asyncio
from collections.abc import Awaitable, Callable

from shelter_core import ConnectionUnavailable

type SleepUntil = Callable[[float], Awaitable[None]]


class Timers:
    def __init__(self, sleep_until: SleepUntil) -> None:
        self._sleep_until = sleep_until
        self._group: asyncio.TaskGroup | None = None
        self._waiting: dict[str, asyncio.Task[None]] = {}

    async def run(self) -> None:
        """Owns the timers until the connection stops, which cancels it and them."""
        async with asyncio.TaskGroup() as group:
            self._group = group
            await asyncio.Event().wait()

    def at(self, key: str, when: float, job: Callable[[], None]) -> None:
        """Run `job` at `when`, in place of the job that waits for `key`."""
        self.cancel(key)
        if self._group is None:
            raise ConnectionUnavailable("The connection's timers are not running")
        waiting = self._run_at(key, when, job)
        try:
            task = self._group.create_task(waiting)
        except RuntimeError as err:
            # The group has exited or is exiting: the connection stops.
            waiting.close()
            raise ConnectionUnavailable("The connection is stopping") from err
        self._waiting[key] = task

    def cancel(self, key: str) -> None:
        task = self._waiting.pop(key, None)
        if task is not None:
            task.cancel()

    async def _run_at(self, key: str, when: float, job: Callable[[], None]) -> None:
        await self._sleep_until(when)
        del self._waiting[key]
        job()
