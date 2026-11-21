"""Recording what a PipeWire sink plays, for the spectrum: the plugin's I/O edge (§5.6: a
command it reads while its connection runs, not a process)."""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from typing import Protocol

from shelter_core import OperationFailed

from shelter_spotify.spectrum import CHANNELS, RATE

PROGRAM = "pw-record"
CHUNK = 16_384
EXIT_TIMEOUT = 2.0


class Recorder(Protocol):
    def record(self, sink: str | None) -> AsyncIterator[bytes]:
        """Raw 48 kHz stereo float32 from `sink`'s monitor (the default output's when None),
        until the caller stops reading. Raises `OperationFailed` when it cannot record."""
        ...


class PwRecord:
    """`pw-record` as a child process of the hub, writing to its stdout."""

    async def record(self, sink: str | None) -> AsyncIterator[bytes]:
        # Without --raw it writes a container (AU, big-endian) to stdout.
        argv = [PROGRAM, "--raw", "--rate", str(RATE), "--channels", str(CHANNELS)]
        argv += ["--format", "f32"]
        # Records the sink's monitor, not a microphone.
        argv += ["-P", "{ stream.capture.sink = true }"]
        if sink is not None:
            argv += ["--target", sink]
        argv.append("-")
        try:
            proc = await asyncio.create_subprocess_exec(
                *argv,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
        except OSError as e:
            raise OperationFailed(f"cannot run {PROGRAM}: {e.strerror or e}") from None
        assert proc.stdout is not None
        try:
            while chunk := await proc.stdout.read(CHUNK):
                yield chunk
            code = await _exit_code(proc)  # its stdout ended: it is exiting by itself
        finally:
            if proc.returncode is None:
                with contextlib.suppress(ProcessLookupError):
                    proc.kill()
                await _exit_code(proc)
        raise OperationFailed(f"{PROGRAM} stopped (exit code {code})")


async def _exit_code(proc: asyncio.subprocess.Process) -> int | None:
    with contextlib.suppress(TimeoutError):
        async with asyncio.timeout(EXIT_TIMEOUT):
            return await proc.wait()
    return None
