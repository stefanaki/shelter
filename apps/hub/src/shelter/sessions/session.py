import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from fastapi import WebSocketDisconnect
from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import InvalidArguments, OperationFailed, Role, summarize

from shelter.auth import Client
from shelter.calls import answer
from shelter.channels import Channels, SocketClient
from shelter.operations import Operations
from shelter.sessions.outbox import Outbox
from shelter.wire import (
    CLIENT_MESSAGES,
    CallMessage,
    ChannelMessage,
    ConnectionMessage,
    HelloMessage,
    ResultMessage,
    SyncMessage,
    error_out,
)

log = logging.getLogger(__name__)

UNAUTHORIZED = 4401
FORBIDDEN = 4403
_INTERNAL_ERROR = 1011
_TRY_AGAIN_LATER = 1013
# Closing waits this long for a client's close frame.
_CLOSE_TIMEOUT = 5.0
# A client that takes no message for this long is closed; it syncs again on reconnect.
SEND_TIMEOUT = 30.0
# A client that sends nothing, not even a ping, for this long is closed (architecture §5.4).
# Clients ping every 25 s, and a hidden browser tab's timers run about once a minute.
IDLE_TIMEOUT = 90.0
# Maximum concurrent in-flight operation calls per client socket.
MAX_IN_FLIGHT_CALLS = 32
# Results, events and channel messages without `latest` a client may leave unsent; past it
# the client is closed and syncs again.
QUEUE_LIMIT = 1000

_FIELDS: TypeAdapter[dict[str, JsonValue]] = TypeAdapter(dict[str, JsonValue])


class Socket(Protocol):
    """An accepted WebSocket, as Starlette's."""

    async def send_text(self, data: str) -> None: ...

    async def receive(self) -> Mapping[str, object]:
        """The next ASGI message: `websocket.receive` or `websocket.disconnect`."""
        ...

    async def close(self, code: int = 1000) -> None: ...


@dataclass(frozen=True, slots=True)
class Synced:
    """A sync, and each of its entities' id and `state` message."""

    message: SyncMessage
    states: list[tuple[str, str]]


class _Closed(Exception):
    pass


class Session:
    def __init__(
        self,
        socket: Socket,
        client: Client,
        operations: Operations,
        channels: Channels,
        address: str | None,
    ) -> None:
        self.client = client
        self.role: Role = client.role
        self.outbox = Outbox(limit=QUEUE_LIMIT, full=self._overflowed)
        self._socket = socket
        self._operations = operations
        self._channels = channels
        self._channel_client = SocketClient(client, self.outbox, address)
        # Connections this client was shown, so it is told only of those that leave its view.
        self._known: set[str] = set()
        self._known_entities: set[str] = set()
        self._synced = False
        self._in_flight = 0
        self._close_code = 1000
        self._closing = asyncio.Event()

    def knows_entity(self, entity_id: str) -> bool:
        return entity_id in self._known_entities

    def connection(
        self, message: ConnectionMessage, text: str, states: list[tuple[str, str]]
    ) -> None:
        """Queue a slice, then the states of its entities."""
        if message.connection is not None:
            self._known.add(message.id)
        elif message.id in self._known or not self._synced:
            self._known.discard(message.id)
        else:
            return
        prefix = f"{message.id}."
        self._known_entities = {e for e in self._known_entities if not e.startswith(prefix)}
        self._known_entities |= {e.id for e in message.entities}
        self.outbox.put_latest(("connection", message.id), text)
        for entity_id, state in states:
            self.outbox.put_latest(("state", entity_id), state)

    def close(self, code: int) -> None:
        self._close_code = code
        self._closing.set()

    async def run(self, hello: HelloMessage, sync: Callable[[], Awaitable[Synced]]) -> None:
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self._wait_closing())
                await self._send(hello.model_dump_json())
                synced = await sync()
                # Slices queued meanwhile may be newer than the sync; they are sent after it.
                self._known |= {c.id for c in synced.message.connections}
                self._known_entities |= {e.id for e in synced.message.entities}
                self._synced = True
                await self._send(synced.message.model_dump_json())
                for _, state in synced.states:
                    await self._send(state)
                tasks.create_task(self._write())
                await self._read(tasks)
        except* (_Closed, WebSocketDisconnect):
            pass
        except* Exception:
            log.exception("session of %s failed", self.client.name)
            self._close_code = _INTERNAL_ERROR
        finally:
            self._channels.closed(self._channel_client)
            await self.close_now(self._close_code)

    def _overflowed(self) -> None:
        log.info("client %s let too many messages pile up; closing its socket", self.client.name)
        self.close(_TRY_AGAIN_LATER)

    async def close_now(self, code: int) -> None:
        with contextlib.suppress(Exception):
            async with asyncio.timeout(_CLOSE_TIMEOUT):
                await self._socket.close(code)

    async def _wait_closing(self) -> None:
        await self._closing.wait()
        raise _Closed

    async def _write(self) -> None:
        while True:
            for text in await self.outbox.take():
                await self._send(text)

    async def _send(self, text: str) -> None:
        try:
            async with asyncio.timeout(SEND_TIMEOUT):
                await self._socket.send_text(text)
        except TimeoutError:
            log.info("client %s is too slow; closing its socket", self.client.name)
            self._close_code = _TRY_AGAIN_LATER
            raise _Closed from None

    async def _read(self, tasks: asyncio.TaskGroup) -> None:
        while True:
            try:
                async with asyncio.timeout(IDLE_TIMEOUT):
                    message = await self._socket.receive()
            except TimeoutError:
                log.info(
                    "client %s was idle for %g s; closing its socket",
                    self.client.name,
                    IDLE_TIMEOUT,
                )
                self._close_code = _TRY_AGAIN_LATER
                raise _Closed from None
            if message["type"] == "websocket.disconnect":
                raise _Closed
            text = message.get("text")
            if not isinstance(text, str):
                continue
            try:
                received = CLIENT_MESSAGES.validate_json(text)
            except ValidationError as err:
                self._refuse(text, err)
                continue
            if isinstance(received, ChannelMessage):
                self._channels.receive(self._channel_client, received)
            elif self._in_flight >= MAX_IN_FLIGHT_CALLS:
                error = error_out(OperationFailed("too many concurrent calls"))
                self.outbox.put(
                    ResultMessage(id=received.id, ok=False, error=error).model_dump_json()
                )
            else:
                self._in_flight += 1
                tasks.create_task(self._call(received))

    def _refuse(self, text: str, err: ValidationError) -> None:
        """Answer a malformed call if it has an id to answer; drop anything else."""
        try:
            fields = _FIELDS.validate_json(text)
        except ValidationError:
            fields = {}
        call_id = fields.get("id")
        if fields.get("type") == "channel" or not isinstance(call_id, int | str):
            log.debug("dropped a malformed message from %s", self.client.name)
            return
        error = error_out(InvalidArguments(summarize(err, "message")))
        self.outbox.put(ResultMessage(id=call_id, ok=False, error=error).model_dump_json())

    async def _call(self, call: CallMessage) -> None:
        try:
            reply = await answer(self._operations, call, self.client.caller())
            self.outbox.put(reply.model_dump_json())
        finally:
            self._in_flight -= 1
