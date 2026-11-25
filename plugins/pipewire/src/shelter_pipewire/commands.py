"""The command-line tools the plugin drives (pactl, bluetoothctl): its I/O edge."""

import asyncio
import contextlib
from collections.abc import AsyncGenerator, Sequence
from typing import Protocol

from shelter_core import OperationFailed

COMMAND_TIMEOUT = 10.0


class Commands(Protocol):
    async def run(self, argv: Sequence[str], limit: float = COMMAND_TIMEOUT) -> str:
        """Run a command to its end; its stdout. Raises `OperationFailed` with a short
        reason that is safe to show to people."""
        ...

    def follow(self, argv: Sequence[str]) -> AsyncGenerator[str]:
        """A long-running command's output, line by line, until it exits."""
        ...


class Subprocess:
    """Commands as child processes of the hub."""

    async def run(self, argv: Sequence[str], limit: float = COMMAND_TIMEOUT) -> str:
        proc = await _spawn(argv, stderr=asyncio.subprocess.PIPE)
        try:
            async with asyncio.timeout(limit):
                out, err = await proc.communicate()
        except TimeoutError:
            raise OperationFailed(f"{' '.join(argv[:2])} took too long") from None
        finally:
            if proc.returncode is None:  # timed out or cancelled
                await _kill(proc)
        if proc.returncode != 0:
            reason = (err or out).decode(errors="replace").strip().splitlines()
            raise OperationFailed(
                f"{' '.join(argv[:2])} failed: {reason[-1] if reason else proc.returncode}"
            )
        return out.decode(errors="replace")

    async def follow(self, argv: Sequence[str]) -> AsyncGenerator[str]:
        proc = await _spawn(argv, stderr=asyncio.subprocess.DEVNULL)
        assert proc.stdout is not None
        try:
            async for line in proc.stdout:
                yield line.decode(errors="replace")
        finally:
            await _kill(proc)


async def _spawn(argv: Sequence[str], *, stderr: int) -> asyncio.subprocess.Process:
    try:
        return await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=stderr,
        )
    except FileNotFoundError:
        raise OperationFailed(f"{argv[0]} is not installed") from None


async def _kill(proc: asyncio.subprocess.Process) -> None:
    with contextlib.suppress(ProcessLookupError):
        proc.kill()
    await proc.wait()
