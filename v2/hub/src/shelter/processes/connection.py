"""One connection's processes (`self.processes`), and what the hub does with all of them."""

import asyncio
import logging
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from shelter_core import ConnectionUnavailable, OperationFailed, ProcessState

from shelter.processes.spec import ProcessRunner, ProcessSpec, check_name

log = logging.getLogger(__name__)


class ConnectionProcesses:
    """Implements `shelter_core.Processes` for one attempt at running a connection."""

    def __init__(self, runner: ProcessRunner, connection: str, directory: Path) -> None:
        self._runner = runner
        self._connection = connection
        self._directory = directory
        # Names ensured or kept since this attempt began; the sweep stops the others.
        self._wanted: set[str] = set()
        self._closed = False

    @property
    def directory(self) -> Path:
        return self._directory

    async def ensure(
        self,
        name: str,
        argv: Sequence[str],
        *,
        env: Mapping[str, str] | None = None,
        fatal_exit_codes: Mapping[int, str] | None = None,
        restart_seconds: float = 5.0,
    ) -> ProcessState:
        self._check_open()
        spec = ProcessSpec(
            self._connection,
            name,
            tuple(argv),
            dict(env or {}),
            dict(fatal_exit_codes or {}),
            restart_seconds,
        )
        self._wanted.add(name)
        return await self._runner.ensure(spec)

    def keep(self, name: str) -> None:
        check_name(self._connection, name)
        self._wanted.add(name)

    async def stop(self, name: str) -> ProcessState:
        self._check_open()
        self._wanted.discard(name)
        return await self._runner.stop(self._connection, name)

    async def state(self, name: str) -> ProcessState:
        return await self._runner.state(self._connection, name)

    async def states(self) -> list[ProcessState]:
        """The processes this attempt ensured or kept."""
        return list(await asyncio.gather(*(self.state(n) for n in sorted(self._wanted))))

    async def sweep(self) -> None:
        """Stop this connection's processes that its start neither ensured nor kept (e.g.
        a player taken out of its settings)."""
        await stop_except(self._runner, lambda c, n: c != self._connection or n in self._wanted)

    def close(self) -> None:
        self._closed = True

    def _check_open(self) -> None:
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")


async def stop_except(
    runner: ProcessRunner, keep: Callable[[str, str], bool]
) -> list[tuple[str, str]]:
    """Stop each process `keep(connection, name)` refuses. Returns those stopped."""
    stopped: list[tuple[str, str]] = []
    for connection, name in await runner.owned():
        if not keep(connection, name):
            log.info("stopping process %s/%s: nothing wants it any more", connection, name)
            await runner.stop(connection, name)
            stopped.append((connection, name))
    return stopped


def problems(states: Sequence[ProcessState]) -> tuple[str | None, str | None]:
    """(failed, restarting): each a problem for health, or None. A kept process that is
    not started yet is neither."""
    failed = [f"{s.name}: {s.message}" for s in states if s.status == "failed"]
    restarting = [f"{s.name}: {s.message}" for s in states if s.status == "restarting"]
    return ("; ".join(failed) or None, "; ".join(restarting) or None)


class NoProcesses:
    """The runner of a hub that runs no processes (`SHELTER_PROCESSES=off`)."""

    async def ensure(self, spec: ProcessSpec) -> ProcessState:
        raise OperationFailed(f"{spec.connection}: this hub runs no processes")

    async def stop(self, connection: str, name: str) -> ProcessState:
        return ProcessState(name, "stopped")

    async def state(self, connection: str, name: str) -> ProcessState:
        return ProcessState(name, "stopped")

    async def owned(self) -> list[tuple[str, str]]:
        return []
