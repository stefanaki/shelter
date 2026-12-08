"""One connection's processes (`self.processes`), and what the hub does with all of them."""

import logging
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from shelter_core import ConnectionUnavailable, OperationFailed, Processes, ProcessState

from shelter.processes.spec import ProcessRunner, ProcessSpec, check_name

log = logging.getLogger(__name__)


class ConnectionProcesses(Processes):
    """One attempt at running a connection: each start gets a new one."""

    def __init__(
        self, runner: ProcessRunner, connection: str, *, directory: Path, data_directory: Path
    ) -> None:
        self._runner = runner
        self._connection = connection
        self._directory = directory
        self._data_directory = data_directory
        # Names ensured or kept since this attempt began; the sweep stops the others.
        self._wanted: set[str] = set()
        self._closed = False

    @property
    def directory(self) -> Path:
        return self._directory

    @property
    def data_directory(self) -> Path:
        return self._data_directory

    async def ensure(
        self,
        name: str,
        argv: Sequence[str],
        *,
        env: Mapping[str, str] | None = None,
        fatal_exit_codes: Mapping[int, str] | None = None,
        restart_seconds: float = 5.0,
    ) -> ProcessState:
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")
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

    async def states(self) -> list[ProcessState]:
        return [await self._runner.state(self._connection, name) for name in sorted(self._wanted)]

    async def sweep(self) -> None:
        def wanted(connection: str, name: str) -> bool:
            return connection != self._connection or name in self._wanted

        await stop_except(self._runner, wanted)

    def close(self) -> None:
        self._closed = True


async def stop_except(
    runner: ProcessRunner, keep: Callable[[str, str], bool]
) -> list[tuple[str, str]]:
    stopped: list[tuple[str, str]] = []
    # One unit that does not stop must not keep the others running.
    failures: list[str] = []
    for connection, name in await runner.owned():
        if keep(connection, name):
            continue
        log.info("stopping process %s/%s: nothing wants it any more", connection, name)
        try:
            await runner.stop(connection, name)
        except OperationFailed as err:
            failures.append(str(err))
            continue
        stopped.append((connection, name))
    if failures:
        raise OperationFailed("; ".join(failures))
    return stopped


def problems(states: Sequence[ProcessState]) -> tuple[str | None, str | None]:
    """(failed, restarting) for health, each None when there is none. A kept process that
    has not started yet is neither."""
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
