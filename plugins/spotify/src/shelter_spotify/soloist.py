"""A client for Spotify Soloist's local WebSocket API
(https://developer.spotify.com/documentation/soloist).

Soloist listens on 127.0.0.1 with an OS-assigned port, which it writes to
`<data-dir>/ws.port`. The API:

    client -> {"type": "command", "command": "play", "uri": "spotify:album:…"}
    server -> {"type": "command_result", "command": "play"}       accepted, not yet done
              {"type": "error", "message": "…"}                    to the sender only
              auth_state, playback_state, track_changed, playback_changed, volume_changed,
              device_changed, context_changed, options_changed, position_sync, queue_changed

On connect the server sends `auth_state` (and `playback_state` once logged in). There are
no request ids, so the client sends one command at a time and takes the next
`command_result` for it (or the next `error`) as its answer. A query, such as `get_queue`,
is answered by an event instead (`queue_changed`); a broadcast of that event, sent as the
queue changes, may be taken for the answer, with at most 10 entries. The API has no authentication:
it stays on loopback, and the client refuses any other address.
"""

import asyncio
import contextlib
import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import replace
from pathlib import Path
from typing import Protocol

from pydantic import ValidationError
from shelter_core import (
    ConnectionUnavailable,
    InvalidArguments,
    OperationTimeout,
    describe_error,
)
from websockets.asyncio.client import ClientConnection
from websockets.asyncio.client import connect as ws_connect
from websockets.exceptions import ConnectionClosed

from shelter_spotify.soloist_state import Event, SoloistState

COMMAND_TIMEOUT = 5.0
CONNECT_TIMEOUT = 5.0
CLOSE_TIMEOUT = 2.0
LOOPBACK = frozenset({"127.0.0.1", "::1", "localhost"})
MAX_MESSAGE = 2**22
FIRST_RETRY = 0.2


class Transport(Protocol):
    async def send(self, text: str) -> None: ...
    async def recv(self) -> str:
        """The next message; raises when the connection is gone."""
        ...

    async def close(self) -> None: ...


type Connect = Callable[[], Awaitable[Transport]]


class _WebSocket:
    def __init__(self, ws: ClientConnection) -> None:
        self._ws = ws

    async def send(self, text: str) -> None:
        await self._ws.send(text)

    async def recv(self) -> str:
        message = await self._ws.recv()
        return message if isinstance(message, str) else message.decode()

    async def close(self) -> None:
        await self._ws.close()


def websocket_connect(data: Path) -> Connect:
    """Connects to the Soloist whose data dir is `data`, at the port it wrote there."""

    async def connect() -> Transport:
        try:
            port = int((data / "ws.port").read_text().strip())
            addr_file = data / "ws.addr"
            addr = addr_file.read_text().strip() if addr_file.exists() else ""
        except (OSError, ValueError) as err:
            raise ConnectionError(f"Soloist isn't listening yet ({data}/ws.port): {err}") from err
        addr = addr or "127.0.0.1"
        if addr not in LOOPBACK:
            raise ConnectionError(f"Soloist listens on {addr}; only loopback is used")
        host = f"[{addr}]" if ":" in addr else addr
        async with asyncio.timeout(CONNECT_TIMEOUT):
            ws = await ws_connect(f"ws://{host}:{port}", max_size=MAX_MESSAGE)
        return _WebSocket(ws)

    return connect


class SoloistClient:
    """One Soloist's WebSocket: reconnects for as long as it runs; `state` stays current
    and `on_change` hears every change."""

    def __init__(
        self,
        connect: Connect,
        on_change: Callable[[SoloistState], None],
        log: logging.Logger,
        *,
        retry_max: float = 5.0,
    ) -> None:
        self._connect = connect
        self._on_change = on_change
        self._log = log
        self._retry_max = retry_max
        self.state = SoloistState()
        self.last_error = ""
        self._transport: Transport | None = None
        self._lock = asyncio.Lock()  # one command in flight: answers carry no ids
        # The command in flight, the event type that answers it, and its answer.
        self._pending: tuple[str, str, asyncio.Future[Event]] | None = None
        self._changed = asyncio.Event()

    async def run(self) -> None:
        delay = FIRST_RETRY
        while True:
            try:
                transport = await self._connect()
            except Exception as err:
                self._lost(err)
                await asyncio.sleep(delay)
                delay = min(delay * 2, self._retry_max)
                continue
            delay = FIRST_RETRY
            self._transport = transport
            self.last_error = ""
            # A new session: nothing from before the drop holds until Soloist says so.
            self._set(SoloistState(connected=True))
            try:
                await self._send(transport, _command("get_auth_state"))
                while True:
                    self._handle(await transport.recv())
            except Exception as err:
                self._lost(err)
            finally:
                self._transport = None
                await _close(transport)
            await asyncio.sleep(delay)

    def _lost(self, err: Exception) -> None:
        message = describe_error(err)
        if self.state.connected or message != self.last_error:
            self._log.debug("Soloist connection: %s", message)
        self.last_error = message
        if self._pending and not self._pending[2].done():
            self._pending[2].set_exception(ConnectionUnavailable("the player's connection dropped"))
        if self.state.connected:
            self._set(replace(self.state, connected=False))

    def _handle(self, text: str) -> None:
        try:
            event = Event.model_validate_json(text)
        except ValidationError as err:
            self._log.debug("Soloist sent an unexpected message: %s", err)
            return
        pending = self._pending if self._pending and not self._pending[2].done() else None
        if event.type == "error":
            if pending is None:
                self._log.debug("Soloist: %s", event.message)
            else:
                pending[2].set_exception(InvalidArguments(f"Soloist: {event.message}"))
            return
        if (
            pending is not None
            and event.type == pending[1]
            and (event.type != "command_result" or event.command == pending[0])
        ):
            pending[2].set_result(event)
        if (changed := self.state.apply(event)) is not None:
            self._set(changed)

    def _set(self, state: SoloistState) -> None:
        self.state = state
        self._on_change(state)
        self._changed.set()  # wakes every `wait_for`

    async def command(self, name: str, **fields: str | int | bool) -> None:
        """Send a command and wait until Soloist accepts it (not until it's done: use
        `wait_for` for that)."""
        await self.ask(name, "command_result", **fields)

    async def ask(self, name: str, answer: str, **fields: str | int | bool) -> Event:
        """Send a command and wait for the event of type `answer` that answers it."""
        async with self._lock:
            transport = self._transport
            if transport is None:
                raise ConnectionUnavailable(
                    f"the player isn't running ({self.last_error or 'starting'})"
                )
            done = asyncio.get_running_loop().create_future()
            self._pending = (name, answer, done)
            try:
                async with asyncio.timeout(COMMAND_TIMEOUT):
                    await transport.send(_command(name, **fields))
                    return await done
            except TimeoutError:
                raise OperationTimeout(f"Soloist didn't answer {name}") from None
            except (ConnectionClosed, OSError) as err:
                raise ConnectionUnavailable(
                    f"the player's connection dropped: {describe_error(err)}"
                ) from err
            finally:
                self._pending = None

    async def wait_for(self, check: Callable[[SoloistState], bool], within: float) -> bool:
        """Wait until the state passes `check` (e.g. the new track shows). False if it
        doesn't within `within` seconds."""
        try:
            async with asyncio.timeout(within):
                while not check(self.state):
                    self._changed.clear()
                    await self._changed.wait()
            return True
        except TimeoutError:
            return False

    async def _send(self, transport: Transport, text: str) -> None:
        async with asyncio.timeout(COMMAND_TIMEOUT):
            await transport.send(text)


async def _close(transport: Transport) -> None:
    with contextlib.suppress(Exception):
        async with asyncio.timeout(CLOSE_TIMEOUT):
            await transport.close()


def _command(name: str, **fields: str | int | bool) -> str:
    return json.dumps({"type": "command", "command": name, **fields})
