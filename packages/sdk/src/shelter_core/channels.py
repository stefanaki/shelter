"""Channels (§4.5): live messages between a connection and the clients that open them."""

from collections.abc import Mapping
from typing import Protocol

from pydantic import JsonValue

from shelter_core.caller import Role

type Body = dict[str, JsonValue]


class ChannelClient(Protocol):
    """One client's socket, as a channel handler sees it."""

    @property
    def id(self) -> str: ...
    @property
    def name(self) -> str: ...
    @property
    def role(self) -> Role: ...
    @property
    def address(self) -> str | None:
        """The socket's peer IP address, if known."""
        ...

    def send(
        self, channel: str, msg: Mapping[str, JsonValue], *, latest: str | None = None
    ) -> None:
        """Queue `msg` for the client. With `latest`, it replaces this channel's message of
        the same key that the client has not received yet (a frame of a live stream)."""
        ...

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


class ChannelHandler(Protocol):
    """Called on the event loop as messages arrive, so each call must be cheap; slow work
    goes to the handler's own tasks. A client's first message on a channel opens it."""

    def opened(self, client: ChannelClient, hello: Body) -> None: ...
    def message(self, client: ChannelClient, msg: Body) -> None: ...
    def closed(self, client: ChannelClient) -> None:
        """The client's socket closed. Its open requests have failed."""
        ...
