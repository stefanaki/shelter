"""Client channels: a handler talks with each client that opens its channel (§5.4)."""

import asyncio
import itertools
import json
import logging
from collections.abc import Callable, Mapping
from typing import Protocol

from pydantic import JsonValue
from shelter_core import ConnectionUnavailable, OperationTimeout, PluginContractError

from shelter.auth import Client
from shelter.caller import Role
from shelter.outbox import Outbox
from shelter.wire import ChannelMsg

type Body = dict[str, JsonValue]

# The kernel's own keys on a channel message; a body may not use them.
_RESERVED = frozenset(ChannelMsg.model_fields)

log = logging.getLogger(__name__)


class ChannelHandler(Protocol):
    """Called on the event loop as messages arrive, so each call must be cheap; slow work
    goes to the handler's own tasks. A client's first message on a channel opens it."""

    def opened(self, client: "ChannelClient", hello: Body) -> None: ...
    def message(self, client: "ChannelClient", msg: Body) -> None: ...
    def closed(self, client: "ChannelClient") -> None:
        """The client's socket closed. Its open requests have failed."""
        ...


class ChannelClient(Protocol):
    """One client's socket, as a channel handler sees it."""

    @property
    def id(self) -> str: ...
    @property
    def name(self) -> str: ...
    @property
    def role(self) -> Role: ...

    def send(self, channel: str, msg: Mapping[str, JsonValue]) -> None: ...

    async def request(
        self,
        channel: str,
        msg: Mapping[str, JsonValue],
        *,
        timeout: float,  # noqa: ASYNC109
    ) -> Body:
        """Send `msg` and return the client's reply. Raises `OperationTimeout` without a
        reply in time, `ConnectionUnavailable` when the socket closes first. The timeout is
        the request's own, apart from the caller's deadline."""
        ...


class SocketClient:
    """A `ChannelClient` on one session's outbox. The session and `Channels` drive the rest."""

    def __init__(self, client: Client, outbox: Outbox) -> None:
        self.id = client.id
        self.name = client.name
        self.role: Role = client.role
        self._outbox = outbox
        self._ids = itertools.count(1)
        self._waiting: dict[tuple[str, int], asyncio.Future[Body]] = {}
        self._closed = False

    def send(self, channel: str, msg: Mapping[str, JsonValue]) -> None:
        self.deliver(encode(channel, msg))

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
            self.deliver(encode(channel, msg, request))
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

    def deliver(self, text: str) -> None:
        if not self._closed:
            self._outbox.put(text)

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
    """Handlers by channel, and the clients that opened each one."""

    def __init__(self) -> None:
        self._handlers: dict[str, ChannelHandler] = {}
        self._open: dict[str, set[SocketClient]] = {}

    def register(self, channel: str, handler: ChannelHandler) -> None:
        if channel in self._handlers:
            raise PluginContractError(f"channel {channel!r} is already registered")
        self._handlers[channel] = handler
        self._open[channel] = set()

    def broadcast(
        self, channel: str, msg: Mapping[str, JsonValue], *, role: Role | None = None
    ) -> None:
        """Send `msg` to every client of `role` (any role when None) that opened `channel`."""
        text = encode(channel, msg)
        for client in self._open.get(channel, ()):
            if role is None or client.role == role:
                client.deliver(text)

    def receive(self, client: SocketClient, msg: ChannelMsg) -> None:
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
        """The client's socket closed: fail its requests, then tell each channel it opened."""
        client.close()
        # A copy: a handler may register a channel.
        for channel, members in list(self._open.items()):
            if client in members:
                members.discard(client)
                _guard(channel, self._handlers[channel].closed, client)


def _guard[*A](channel: str, call: Callable[[*A], None], *args: *A) -> None:
    """One handler's failure must not end the client's session."""
    try:
        call(*args)
    except Exception:
        log.exception("handler of channel %s failed", channel)
