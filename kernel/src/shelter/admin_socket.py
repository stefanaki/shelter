"""The admin socket: the operation entry point for the `shelter` CLI on a running hub, as an
owner (§11).

Access control is the filesystem: the socket is 0600 in a 0700 directory. Nothing is
trusted because it comes from loopback, so this is never served on the network.
"""

import contextlib
import fcntl
import os
import socket
from collections.abc import Generator
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from shelter_core import Caller, ShelterError

from shelter.calls import answer
from shelter.config import Paths
from shelter.files import private_dir
from shelter.operations import Operations
from shelter.wire import CallMessage, ResultMessage

ADMIN = Caller("owner", "admin socket")


def admin_app(operations: Operations) -> FastAPI:
    app = FastAPI(title="Shelter admin", openapi_url=None, docs_url=None, redoc_url=None)

    @app.post("/call")
    async def call(message: CallMessage) -> ResultMessage:
        return await answer(operations, message, ADMIN)

    return app


@contextlib.contextmanager
def claim(paths: Paths) -> Generator[socket.socket]:
    """Hold the data directory and the admin socket for this hub alone.

    An exclusive lock on `hub.lock` in each directory, held until the block exits, refuses
    a second hub; a socket file found while holding the runtime one is a crashed hub's.
    """
    with contextlib.ExitStack() as held:
        # One directory may serve as both; flock refuses a second descriptor on one file.
        for directory in dict.fromkeys(d.resolve() for d in (paths.data_dir, paths.runtime_dir)):
            held.enter_context(_hold_directory(directory))
        yield held.enter_context(_listen(paths.admin_socket))


@contextlib.contextmanager
def _hold_directory(directory: Path) -> Generator[None]:
    """Hold `directory` for this process alone, as a running hub does."""
    private_dir(directory)
    lock = os.open(directory / "hub.lock", os.O_CREAT | os.O_RDWR, 0o600)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ShelterError(f"another hub is running on {directory}") from None
        yield
    finally:
        # Closing the descriptor releases the lock.
        os.close(lock)


@contextlib.contextmanager
def _listen(path: Path) -> Generator[socket.socket]:
    path.unlink(missing_ok=True)
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        # No window in which another user could connect before the chmod.
        umask = os.umask(0o177)
        try:
            sock.bind(str(path))
        finally:
            os.umask(umask)
        try:
            path.chmod(0o600)
            sock.listen()
            yield sock
        finally:
            path.unlink(missing_ok=True)


class _Server(uvicorn.Server):
    """Leaves signals to the main server, which stops this one through `AdminServer.stop`."""

    @contextlib.contextmanager
    def capture_signals(self) -> Generator[None]:
        yield


class AdminServer:
    def __init__(self, app: FastAPI, sock: socket.socket) -> None:
        # The main server configured logging; the admin app has no lifespan.
        config = uvicorn.Config(app, log_config=None, access_log=False, lifespan="off")
        self._server = _Server(config)
        self._sock = sock

    async def run(self) -> None:
        """Serve until `stop`."""
        await self._server.serve(sockets=[self._sock])

    def stop(self) -> None:
        self._server.should_exit = True
