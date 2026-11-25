"""Each process is a transient systemd user unit, `shelter-<connection>-<name>.service`.

systemd restarts it and logs it to the journal, and it outlives the hub, so music does not
stop on a deploy. The unit's description names the hub and the hash of the spec it was
started with: on the next start an equal hash adopts the unit, another one restarts it.
"""

import asyncio
import hashlib
import logging
import os
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from shelter_core import OperationFailed, ProcessState, describe_error

from shelter.processes.spec import UNIT_PREFIX, ProcessSpec, describe_exit, unit_name

log = logging.getLogger(__name__)

# systemctl answers at once; systemd-run waits for the unit to start.
COMMAND_TIMEOUT = 30.0

_DESCRIPTION = re.compile(
    r"^Shelter process (?P<connection>[a-z0-9_]+)/(?P<name>[a-z0-9_]+) "
    r"\(hub (?P<hub>[0-9a-f]+), spec (?P<hash>[0-9a-f]+)\)$"
)
_SHOW = "LoadState,ActiveState,SubState,ExecMainStatus,ExecMainCode,Description"
_ALIVE = ("active", "activating", "reloading")
# `ExecMainCode` CLD_KILLED: `ExecMainStatus` is the signal.
_KILLED = "2"


@dataclass(frozen=True, slots=True)
class CommandResult:
    code: int
    out: str
    err: str


class CommandRunner(Protocol):
    async def __call__(self, argv: Sequence[str], env: Mapping[str, str]) -> CommandResult: ...


async def run_command(argv: Sequence[str], env: Mapping[str, str]) -> CommandResult:
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env={**os.environ, **env},
        )
    except OSError as err:
        return CommandResult(127, "", f"{argv[0]}: {describe_error(err)}")
    try:
        async with asyncio.timeout(COMMAND_TIMEOUT):
            out, err = await proc.communicate()
    except TimeoutError:
        await _kill(proc)
        return CommandResult(124, "", f"{argv[0]} timed out")
    except BaseException:
        # A caller that gave up must not leave `systemd-run` to start a unit later.
        await _kill(proc)
        raise
    code = proc.returncode or 0
    return CommandResult(code, out.decode(errors="replace"), err.decode(errors="replace"))


async def _kill(proc: asyncio.subprocess.Process) -> None:
    if proc.returncode is None:
        proc.kill()
    # Shielded: a second cancellation must not leave a zombie.
    await asyncio.shield(proc.wait())


def hub_key(data_dir: Path) -> str:
    """Names one hub by its data directory, so a test hub on the same machine never adopts
    or stops the real one's units."""
    return hashlib.sha256(str(data_dir.resolve()).encode()).hexdigest()[:8]


class SystemdRunner:
    def __init__(self, run: CommandRunner, *, hub: str) -> None:
        self._run = run
        self._hub = hub
        # What each process was last ensured with: its fatal exit codes name its failures.
        self._specs: dict[tuple[str, str], ProcessSpec] = {}

    def description(self, spec: ProcessSpec) -> str:
        return f"Shelter process {spec.connection}/{spec.name} (hub {self._hub}, spec {spec.hash})"

    async def ensure(self, spec: ProcessSpec) -> ProcessState:
        self._specs[(spec.connection, spec.name)] = spec
        props = await self._show(spec.unit)
        loaded = props.get("LoadState") == "loaded"
        alive = props.get("ActiveState") in _ALIVE
        if loaded and alive and props.get("Description") == self.description(spec):
            return _state(spec.name, props, spec.fatal_exit_codes)
        if loaded and not self._ours(props.get("Description", "")):
            raise OperationFailed(f"{spec.unit} exists, but this hub did not start it")
        if loaded:
            if alive:
                log.info("process %s/%s: its spec changed; restarting", spec.connection, spec.name)
            await self._ctl("stop", spec.unit)
            # A failed unit keeps its name until it is reset.
            await self._ctl("reset-failed", spec.unit)
        await self._start(spec)
        log.info("process %s/%s started as %s", spec.connection, spec.name, spec.unit)
        return await self.state(spec.connection, spec.name)

    async def stop(self, connection: str, name: str) -> ProcessState:
        unit = unit_name(connection, name)
        result = await self._ctl("stop", unit)
        if result.code != 0:
            raise OperationFailed(f"systemctl --user stop {unit}: {_why(result)}")
        # A stopped transient unit is gone, so this may fail; only a failed unit needs it.
        await self._ctl("reset-failed", unit)
        self._specs.pop((connection, name), None)
        return ProcessState(name, "stopped")

    async def state(self, connection: str, name: str) -> ProcessState:
        spec = self._specs.get((connection, name))
        props = await self._show(unit_name(connection, name))
        return _state(name, props, spec.fatal_exit_codes if spec else {})

    async def owned(self) -> list[tuple[str, str]]:
        result = await self._ctl(
            "list-units", "--all", "--plain", "--no-legend", "--type=service", f"{UNIT_PREFIX}*"
        )
        if result.code != 0:
            raise OperationFailed(f"systemctl --user list-units: {_why(result)}")
        found: list[tuple[str, str]] = []
        for line in result.out.splitlines():
            # unit, load, active, sub, description
            parts = line.split(None, 4)
            if len(parts) < 5:
                continue
            match = _DESCRIPTION.match(parts[4].strip())
            # Only this hub's units: not shelter.service, nor another hub's.
            if (
                match
                and match["hub"] == self._hub
                and parts[0] == unit_name(match["connection"], match["name"])
            ):
                found.append((match["connection"], match["name"]))
        return found

    def _ours(self, description: str) -> bool:
        match = _DESCRIPTION.match(description)
        return match is not None and match["hub"] == self._hub

    async def _start(self, spec: ProcessSpec) -> None:
        argv = [
            "systemd-run",
            "--user",
            "--quiet",
            f"--unit={spec.unit}",
            f"--description={self.description(spec)}",
            "--property=Restart=on-failure",
            f"--property=RestartSec={spec.restart_seconds:g}",
            # A unit that keeps failing is restarted for good, at most every RestartSec.
            "--property=StartLimitIntervalSec=0",
        ]
        if spec.fatal_exit_codes:
            codes = " ".join(str(c) for c in sorted(spec.fatal_exit_codes))
            argv.append(f"--property=RestartPreventExitStatus={codes}")
        # By name only: the values travel in systemd-run's environment, not its command line.
        argv += [f"--setenv={key}" for key in sorted(spec.env)]
        argv += ["--", *spec.argv]
        result = await self._run(argv, dict(spec.env))
        if result.code != 0:
            raise OperationFailed(f"cannot start {spec.unit}: {_why(result)}")

    async def _ctl(self, *args: str) -> CommandResult:
        return await self._run(["systemctl", "--user", *args], {})

    async def _show(self, unit: str) -> dict[str, str]:
        result = await self._ctl("show", unit, f"--property={_SHOW}")
        if result.code != 0:
            raise OperationFailed(f"systemctl --user show {unit}: {_why(result)}")
        props: dict[str, str] = {}
        for line in result.out.splitlines():
            key, _, value = line.partition("=")
            props[key] = value
        return props


def _state(name: str, props: Mapping[str, str], fatal: Mapping[int, str]) -> ProcessState:
    active, sub = props.get("ActiveState", ""), props.get("SubState", "")
    code = _int(props.get("ExecMainStatus"))
    exit_code = None if code is None else (-code if props.get("ExecMainCode") == _KILLED else code)
    if props.get("LoadState") != "loaded" or active == "inactive":
        return ProcessState(name, "stopped", exit_code)
    if active == "failed":
        return ProcessState(name, "failed", exit_code, describe_exit(exit_code, fatal))
    if sub == "auto-restart":
        message = f"{describe_exit(exit_code, fatal)}; restarting"
        return ProcessState(name, "restarting", exit_code, message)
    return ProcessState(name, "running")


def _int(value: str | None) -> int | None:
    try:
        return int(value) if value else None
    except ValueError:
        return None


def _why(result: CommandResult) -> str:
    return result.err.strip() or f"exit code {result.code}"
