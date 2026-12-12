import asyncio
from collections.abc import AsyncGenerator, Awaitable
from contextlib import asynccontextmanager

from shelter_core import ConnectionUnavailable

from shelter.tasks import Owned, cancelling


class InFlight:
    """The calls under way into each connection's code from outside its own tasks: an
    operation, a proxied method, a route's handler. They run for their caller's task, which
    a stop of the connection does not end, so each is ended here when its connection
    stops. Calls run only inside `holding()`, whose task group owns their tasks."""

    def __init__(self) -> None:
        self._group: asyncio.TaskGroup | None = None
        self._calls: dict[str, set[asyncio.Task[None]]] = {}
        self._stopped: set[str] = set()

    @asynccontextmanager
    async def holding(self) -> AsyncGenerator[None]:
        """The block calls run in; outside it every call is refused. A call still under way
        when it exits is cancelled and waited for."""
        async with asyncio.TaskGroup() as group:
            self._group = group
            try:
                yield
            finally:
                self._group = None
                for calls in self._calls.values():
                    for call in calls:
                        call.cancel()

    async def run[T](self, connection: str, call: Awaitable[T]) -> T:
        """Await `call` as a call into `connection`. Raises `ConnectionUnavailable` when
        the connection stops before the call ends, or has stopped already."""
        if self._group is None or connection in self._stopped:
            if asyncio.iscoroutine(call):
                call.close()
            raise self._unavailable(connection)
        # A task of its own, so a stop ends the call and not its caller.
        held = Owned(self._group, call)
        calls = self._calls.setdefault(connection, set())
        calls.add(held.task)
        try:
            await held.task
        except asyncio.CancelledError:
            # The caller's own cancellation reached the task through this wait; a stop
            # cancelled the task alone.
            if cancelling():
                raise
            raise self._unavailable(connection) from None
        finally:
            calls.discard(held.task)
            if not calls and self._calls.get(connection) is calls:
                del self._calls[connection]
        return held.result()

    def started(self, connection: str) -> None:
        self._stopped.discard(connection)

    async def stopped(self, connection: str) -> None:
        """Refuse calls into `connection` until it starts again, and end those under way.
        Returns once they have ended."""
        self._stopped.add(connection)
        calls = list(self._calls.get(connection, ()))
        for call in calls:
            call.cancel()
        if calls:
            await asyncio.wait(calls)

    def _unavailable(self, connection: str) -> ConnectionUnavailable:
        return ConnectionUnavailable(f"connection {connection!r} has stopped")
