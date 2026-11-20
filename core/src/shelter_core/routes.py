"""A single plugin's own HTTP routes (§4.7), served under `/api/<plugin>/`.

For what a client cannot do over the socket, such as a browser handing over its push
subscription. Bodies and replies are JSON; a reply of `None` is an empty 204.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel

from shelter_core.hub import Role

DEFAULT_TIMEOUT = 10.0


@dataclass(frozen=True, slots=True)
class RouteCaller:
    """The paired client that called a route."""

    client: str
    name: str
    role: Role


class Routes(Protocol):
    """A connection's routes. `path` is lowercase segments (`a-z`, `0-9`, `_`, `-`) joined
    by `/`. A route is for owners unless it says `guests`. The kernel checks the caller's
    role, validates the body (an empty one as `{}`) and bounds the handler by `timeout`; a
    `ShelterError` reaches the client with its HTTP status."""

    def get(
        self,
        path: str,
        handler: Callable[[RouteCaller], Awaitable[BaseModel | None]],
        *,
        guests: bool = False,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None: ...

    def post[M: BaseModel](
        self,
        path: str,
        handler: Callable[[RouteCaller, M], Awaitable[BaseModel | None]],
        *,
        body: type[M],
        guests: bool = False,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None: ...
