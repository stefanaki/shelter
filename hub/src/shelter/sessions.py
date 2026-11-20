"""Client sessions: one per WebSocket, fed by state changes, connection slices and calls (§5.4)."""

import asyncio
import contextlib
import json
import logging
from collections.abc import Awaitable, Callable
from typing import cast

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from pydantic_core import to_jsonable_python
from shelter_core import InvalidArguments, OperationFailed, ShelterError, describe_error

from shelter.auth import Client, Clients
from shelter.caller import Role
from shelter.channels import Channels, SocketClient
from shelter.config import Locale
from shelter.operations import Operations
from shelter.outbox import Outbox
from shelter.state import EntityState
from shelter.validation import summarize
from shelter.view import ROLES, View
from shelter.wire import (
    CallMsg,
    ChannelMsg,
    ClientMessages,
    ConnectionMsg,
    HelloMsg,
    ResultMsg,
    SyncMsg,
    client_out,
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


class Sessions:
    """Every open session. State changes reach a session through its role's visibility;
    a topology change becomes one `connection` slice per role, sent by `run`."""

    def __init__(
        self,
        *,
        view: View,
        operations: Operations,
        clients: Clients,
        channels: Channels,
        version: str,
        locale: Locale,
    ) -> None:
        self._view = view
        self._clients = clients
        self._operations = operations
        self._channels = channels
        self._version = version
        self._locale: Locale = locale
        self._sessions: set[_Session] = set()
        self._dirty: set[str] = set()
        self._wake = asyncio.Event()

    def state_changed(self, entity_id: str, old: EntityState | None, new: EntityState) -> None:
        for session in self._sessions:
            if self._view.visible(session.role, entity_id):
                session.outbox.put_latest(("state", entity_id), new.encoded)

    def changed(self, connection: str) -> None:
        self._view.refresh()
        self._dirty.add(connection)
        self._wake.set()

    def revoked(self, client: str) -> None:
        for session in list(self._sessions):
            if session.client.id == client:
                session.close(UNAUTHORIZED)

    async def run(self) -> None:
        """Send the slices of changed connections until cancelled."""
        while True:
            await self._wake.wait()
            self._wake.clear()
            dirty, self._dirty = self._dirty, set()
            # In parallel: each slice waits for its plugin's health check.
            async with asyncio.TaskGroup() as tasks:
                for connection in sorted(dirty):
                    tasks.create_task(self._send_slice(connection))

    async def _send_slice(self, connection: str) -> None:
        try:
            slices = await self._view.slice(connection)
        except Exception:
            log.exception("cannot build the slice of %s", connection)
            return
        texts = {role: slices[role].model_dump_json() for role in ROLES}
        for session in list(self._sessions):
            session.connection(slices[session.role], texts[session.role])

    async def serve(self, ws: WebSocket, client: Client) -> None:
        """Run an accepted socket's session until either side closes it."""
        session = _Session(ws, client, self._operations, self._channels)
        # A revoke while the client authenticated found no session to close.
        if not self._clients.paired(client.id):
            await session.close_now(UNAUTHORIZED)
            return
        # Before the sync is built, so no change after it is missed.
        self._sessions.add(session)
        try:
            hello = HelloMsg(client=client_out(client), version=self._version, locale=self._locale)
            await session.run(hello, lambda: self._view.sync(client.role))
        finally:
            self._sessions.discard(session)
            self._channels.closed(session.channel_client)


class _Closed(Exception):
    pass


class _Session:
    def __init__(
        self, ws: WebSocket, client: Client, operations: Operations, channels: Channels
    ) -> None:
        self.ws = ws
        self.client = client
        self.role: Role = client.role
        self.outbox = Outbox()
        address = ws.client.host if ws.client else None
        self.channel_client = SocketClient(client, self.outbox, address)
        self._operations = operations
        self._channels = channels
        # Connections this client was shown, so it is told only of those that leave its view.
        self._known: set[str] = set()
        self._synced = False
        self._close_code = 1000
        self._closing = asyncio.Event()

    def connection(self, msg: ConnectionMsg, text: str) -> None:
        if msg.connection is not None:
            self._known.add(msg.id)
        elif msg.id in self._known or not self._synced:
            self._known.discard(msg.id)
        else:
            return
        self.outbox.put_latest(("connection", msg.id), text)

    def close(self, code: int) -> None:
        self._close_code = code
        self._closing.set()

    async def run(self, hello: HelloMsg, sync: Callable[[], Awaitable[SyncMsg]]) -> None:
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self._wait_closing())
                await self._send(hello.model_dump_json())
                synced = await sync()
                # Slices queued meanwhile may be newer than the sync; they are sent after it.
                self._known |= {c.id for c in synced.connections}
                self._synced = True
                await self._send(synced.model_dump_json())
                tasks.create_task(self._write())
                await self._read(tasks)
        except* (_Closed, WebSocketDisconnect):
            pass
        except* Exception:
            log.exception("session of %s failed", self.client.name)
            self._close_code = _INTERNAL_ERROR
        finally:
            await self.close_now(self._close_code)

    async def close_now(self, code: int) -> None:
        with contextlib.suppress(Exception):
            async with asyncio.timeout(_CLOSE_TIMEOUT):
                await self.ws.close(code)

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
                await self.ws.send_text(text)
        except TimeoutError:
            log.info("client %s is too slow; closing its socket", self.client.name)
            self._close_code = _TRY_AGAIN_LATER
            raise _Closed from None

    async def _read(self, tasks: asyncio.TaskGroup) -> None:
        while True:
            message = await self.ws.receive()
            if message["type"] == "websocket.disconnect":
                raise _Closed
            text = message.get("text")
            if not isinstance(text, str):
                continue
            try:
                msg = ClientMessages.validate_json(text)
            except ValidationError as err:
                self._refuse(text, err)
                continue
            if isinstance(msg, ChannelMsg):
                self._channels.receive(self.channel_client, msg)
            else:
                tasks.create_task(self._call(msg))

    def _refuse(self, text: str, err: ValidationError) -> None:
        """Answer a malformed call if it has an id to answer; drop anything else."""
        try:
            raw: object = json.loads(text)
        except ValueError:
            raw = None
        fields = cast(dict[str, object], raw) if isinstance(raw, dict) else {}
        call_id = fields.get("id")
        if fields.get("type") == "channel" or not isinstance(call_id, int | str):
            log.debug("dropped a malformed message from %s", self.client.name)
            return
        error = error_out(InvalidArguments(summarize(err, "message")))
        self.outbox.put(ResultMsg(id=call_id, ok=False, error=error).model_dump_json())

    async def _call(self, call: CallMsg) -> None:
        try:
            result = await self._operations.run(
                call.op, call.args, self.client.caller(), confirmed=call.confirmed
            )
            reply = ResultMsg(id=call.id, ok=True, result=to_jsonable_python(result))
        except ShelterError as err:
            reply = ResultMsg(id=call.id, ok=False, error=error_out(err))
        except Exception as err:
            log.exception("%s from %s failed", call.op, self.client.name)
            failed = OperationFailed(f"{call.op} failed: {describe_error(err)}")
            reply = ResultMsg(id=call.id, ok=False, error=error_out(failed))
        self.outbox.put(reply.model_dump_json())
