"""Client channels (§4.5): a handler talks with each client that opens its channel."""

import asyncio
import itertools
import json
import logging
from collections.abc import Callable, Mapping
from typing import Protocol

from pydantic import JsonValue
from shelter_core import (
    Body,
    ChannelHandler,
    ConnectionUnavailable,
    OperationTimeout,
    PluginContractError,
    Role,
)

from shelter.auth import Client
from shelter.wire import ChannelMessage

# The kernel's own keys on a channel message; a body may not use them.
_RESERVED = frozenset(ChannelMessage.model_fields)

log = logging.getLogger(__name__)


class Outgoing(Protocol):
    """A session's outbox. A protocol, as `shelter.sessions` imports the supervisor, which
    imports this module."""

    def put(self, text: str) -> None: ...
    def put_latest(self, key: tuple[str, str], text: str) -> None: ...


class SocketClient:
    """A `ChannelClient` on one session's outbox. The session and `Channels` drive the rest."""

    def __init__(self, client: Client, outbox: Outgoing, address: str | None) -> None:
        self.id = client.id
        self.name = client.name
        self.role: Role = client.role
        self.address = address
        self._outbox = outbox
        self._ids = itertools.count(1)
        self._waiting: dict[tuple[str, int], asyncio.Future[Body]] = {}
        self._closed = False

    def send(
        self, channel: str, msg: Mapping[str, JsonValue], *, latest: str | None = None
    ) -> None:
        text = encode(channel, msg)
        if self._closed:
            return
        if latest is None:
            self._outbox.put(text)
        else:
            self._outbox.put_latest(("channel", f"{channel}\0{latest}"), text)

    async def request(
        self,
        channel: str,
        msg: Mapping[str, JsonValue],
        *,
        timeout: float,  # noqa: ASYNC109
    ) -> Body:
        if self._closed:
            raise ConnectionUnavailable(f"{self.name} has closed its socket")
        request = next(self._ids)
        key = (channel, request)
        reply = self._waiting[key] = asyncio.get_running_loop().create_future()
        deadline = asyncio.timeout(timeout)
        try:
            self._outbox.put(encode(channel, msg, request))
            async with deadline:
                return await reply
        except TimeoutError:
            if deadline.expired():
                raise OperationTimeout(
                    f"{self.name} did not answer on {channel} within {timeout} s"
                ) from None
            raise
        finally:
            del self._waiting[key]

    def replied(self, channel: str, request: int, body: Body) -> None:
        reply = self._waiting.get((channel, request))
        if reply is None or reply.done():
            log.debug(
                "dropped a late or unknown reply %s on %s from %s", request, channel, self.name
            )
            return
        reply.set_result(body)

    def close(self) -> None:
        self._closed = True
        for reply in self._waiting.values():
            if not reply.done():
                reply.set_exception(ConnectionUnavailable(f"{self.name} closed its socket"))


def encode(channel: str, msg: Mapping[str, JsonValue], request: int | None = None) -> str:
    if reserved := _RESERVED & msg.keys():
        raise PluginContractError(f"a {channel} message may not set {', '.join(sorted(reserved))}")
    head: Body = {"type": "channel", "channel": channel}
    if request is not None:
        head["id"] = request
    return json.dumps(head | dict(msg), separators=(",", ":"))


class Channels:
    """Handlers by channel, and the clients that opened each one. A handler decides what a
    client of each role may do on its channel."""

    def __init__(self) -> None:
        self._handlers: dict[str, ChannelHandler] = {}
        self._open: dict[str, set[SocketClient]] = {}

    def register(self, channel: str, handler: ChannelHandler) -> Callable[[], None]:
        """Returns the remover. A client that writes on the channel after it is removed opens
        it anew, with the handler registered by then."""
        if channel in self._handlers:
            raise PluginContractError(f"channel {channel!r} is already registered")
        self._handlers[channel] = handler
        self._open[channel] = set()

        def remove() -> None:
            if self._handlers.get(channel) is handler:
                del self._handlers[channel]
                del self._open[channel]

        return remove

    def receive(self, client: SocketClient, msg: ChannelMessage) -> None:
        if msg.reply is not None:
            client.replied(msg.channel, msg.reply, msg.body)
            return
        handler = self._handlers.get(msg.channel)
        if handler is None:
            log.debug("dropped a message on unknown channel %r from %s", msg.channel, client.name)
            return
        members = self._open[msg.channel]
        if client in members:
            _guard(msg.channel, handler.message, client, msg.body)
        else:
            members.add(client)
            _guard(msg.channel, handler.opened, client, msg.body)

    def closed(self, client: SocketClient) -> None:
        """The client's session ended: fail its requests, then tell each channel it opened."""
        client.close()
        # A copy: a handler may register or remove a channel.
        for channel, members in list(self._open.items()):
            handler = self._handlers.get(channel)
            if handler is not None and client in members:
                members.discard(client)
                _guard(channel, handler.closed, client)


def _guard[*A](channel: str, call: Callable[[*A], None], *args: *A) -> None:
    """One handler's failure must not end the client's session."""
    try:
        call(*args)
    except Exception:
        log.exception("handler of channel %s failed", channel)
