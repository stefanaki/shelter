"""The advanced tier (§4.7): what plugins shipped with the hub use to reach the rest of the
home and the clients. Any connection has it; a device plugin rarely needs it."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import JsonValue
from pydantic.json_schema import GenerateJsonSchema

from shelter_core.entities import Entity, EntityType
from shelter_core.media.contracts import PlayState
from shelter_core.media.values import Stream, StreamRequest
from shelter_core.operations import OperationSpec

type Role = Literal["owner", "guest"]
# `restored`: the last known value from the DB, not yet confirmed by the plugin.
type EntityStatus = Literal["live", "offline", "restored"]
type Body = dict[str, JsonValue]


@dataclass(frozen=True, slots=True)
class EntityState:
    id: str
    value: EntityType | None
    status: EntityStatus
    at: float


type StateListener = Callable[[str, EntityState | None, EntityState], None]


class Catalog(Protocol):
    """Every installed plugin's operations, known also while their connections are down."""

    def spec(self, op: str) -> OperationSpec:
        """The operation's metadata. Raises `NotFound`."""
        ...

    def validate(self, op: str, args: Mapping[str, JsonValue]) -> None:
        """Check a call without running it: parse the arguments, resolve the target entity,
        check its type and options. An entity whose connection exists but is not running
        passes once the arguments parse. Raises `NotFound` or `InvalidArguments`."""
        ...

    def operations(self) -> list[OperationSpec]:
        """Every plugin's operations, by id; the kernel's own are not among them."""
        ...

    def schema(
        self, op: str, *, generator: type[GenerateJsonSchema] = GenerateJsonSchema
    ) -> dict[str, JsonValue]:
        """The operation's argument schema as a person fills it in: the entities it may
        target now, and the running connections while more than one serves it, as enums.
        `generator` writes the args model's schema. Raises `NotFound`."""
        ...


class Hub(Protocol):
    """The home as the hub sees it. Calls run as the hub: owner, no confirmation."""

    @property
    def catalog(self) -> Catalog: ...

    def state(self, entity_id: str) -> EntityState | None: ...

    def entities(self, type: type[EntityType] = EntityType) -> list[Entity]:
        """The entities of `type` (a subclass counts) of every connection, also while one
        restarts."""
        ...

    def on_change(
        self,
        listener: StateListener,
        *,
        type: type[EntityType] | None = None,
        entity: str | None = None,
    ) -> Callable[[], None]:
        """Call `listener(entity_id, old, new)` on each change of a value of `type` (old or
        new) or of `entity`. It runs on every change, so it must be cheap. Returns the
        remover; the connection's listeners are removed when it stops."""
        ...

    def on_entities(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Call `listener(connection)` when a connection's status or entities change.
        Returns the remover; removed when the connection stops."""
        ...

    async def run(self, op: str, args: Mapping[str, JsonValue]) -> object: ...

    async def stream(self, request: StreamRequest) -> Stream:
        """`media.Source.stream` of the source that `request.item` names."""
        ...

    async def progress(
        self, item: str, position: float, state: PlayState, session: str | None
    ) -> None:
        """`media.Source.progress` of the source that `item` names."""
        ...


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


class Clients(Protocol):
    """Client channels (§5.4)."""

    def register(self, channel: str, handler: ChannelHandler) -> None:
        """Handle `channel` until the connection stops."""
        ...

    def broadcast(
        self, channel: str, msg: Mapping[str, JsonValue], *, role: Role | None = None
    ) -> None:
        """Send `msg` to every client of `role` (any when None) that opened `channel`, one
        of this connection's channels."""
        ...
