from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter
from shelter_core import EntityStatus, InvalidArguments, Locale, LocalText, Role, ShelterError

from shelter.auth import Client, PairingRequest

type RunStatus = Literal["starting", "running", "error", "stopped"]
type HealthLevel = Literal["ok", "degraded", "error"]


class _Wire(BaseModel):
    # Defaults required in the schema: the hub always sends every field.
    model_config: ClassVar[ConfigDict] = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class Health(_Wire):
    level: HealthLevel
    problem: str | None = None


class ClientOut(_Wire):
    id: str
    name: str
    role: Role
    created_at: float
    last_seen_at: float | None


def client_out(client: Client) -> ClientOut:
    return ClientOut(
        id=client.id,
        name=client.name,
        role=client.role,
        created_at=client.created_at,
        last_seen_at=client.last_seen_at,
    )


class PendingOut(_Wire):
    code: str
    name: str
    created_at: float
    expires_at: float


def pending_out(request: PairingRequest) -> PendingOut:
    return PendingOut(
        code=request.code,
        name=request.name,
        created_at=request.created_at,
        expires_at=request.expires_at,
    )


class PairingNotice(_Wire):
    """What owners get on the `pairing` channel: every pending request."""

    pending: list[PendingOut]


class IssueOut(_Wire):
    """One problem at its place in the arguments or settings."""

    loc: list[str | int]
    type: str
    message: str
    ctx: dict[str, JsonValue]


class ErrorOut(_Wire):
    code: str
    message: str
    issues: list[IssueOut] = Field(
        description="Empty for every error but `invalid_arguments` from a validated value."
    )


def error_out(err: ShelterError) -> ErrorOut:
    """The one map from the error hierarchy to the wire."""
    found = err.issues if isinstance(err, InvalidArguments) else ()
    return ErrorOut(
        code=err.code,
        message=str(err),
        issues=[
            IssueOut(loc=list(i.loc), type=i.type, message=i.message, ctx=dict(i.ctx))
            for i in found
        ],
    )


class EntityOut(_Wire):
    id: str
    connection: str
    name: str
    types: list[str] = Field(description="Its type ids, most specific first.")
    guests: bool


class PageOut(_Wire):
    id: str
    title: LocalText = Field(description="One string, or one per locale.")
    icon: str | None = Field(description="A Phosphor icon's name in kebab-case.")
    guests: bool


class UiOut(_Wire):
    """A plugin's built UI: the URLs of its entry and its CSS, and its pages from its
    manifest."""

    entry: str
    css: list[str]
    pages: list[PageOut]


class ConnectionOut(_Wire):
    id: str
    plugin: str
    plugin_name: str = Field(description="Its plugin's name, for what groups its connections")
    name: str = Field(
        description="As a person reads it: its owner's name for it, else its plugin's"
    )
    status: RunStatus
    health: Health
    ui: UiOut | None = Field(description="Its plugin's UI bundle; null draws the shell's fallback.")


# -- hub → client --


class HelloMessage(_Wire):
    type: Literal["hello"] = "hello"
    client: ClientOut
    version: str
    locale: Locale


class SyncMessage(_Wire):
    """Everything this client may see, once, right after `hello`. Each entity's state follows
    as a `state` message."""

    type: Literal["sync"] = "sync"
    connections: list[ConnectionOut]
    entities: list[EntityOut]


class ConnectionMessage(_Wire):
    """Replaces what the client knows of one connection and its entities. `connection` is null
    when it is gone, or no longer in this client's view."""

    type: Literal["connection"] = "connection"
    id: str
    connection: ConnectionOut | None
    entities: list[EntityOut]


class StateMessage(_Wire):
    type: Literal["state"] = "state"
    id: str
    value: dict[str, JsonValue] | None
    status: EntityStatus
    at: float


class EventMessage(_Wire):
    type: Literal["event"] = "event"
    entity: str
    event: str = Field(description="The event's type id, such as `demo.pressed`.")
    data: dict[str, JsonValue]


class ResultMessage(_Wire):
    """The answer to a `call`. Its state changes arrive separately, before or after it."""

    type: Literal["result"] = "result"
    id: int | str
    ok: bool
    result: JsonValue = None
    error: ErrorOut | None = None


class ChannelMessage(BaseModel):
    """A message on a channel, both ways. Its body is the extra fields. `id` marks a request from
    the hub; the client's answer names it as `reply`."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="allow", frozen=True)

    type: Literal["channel"] = "channel"
    channel: str
    id: int | None = None
    reply: int | None = None

    @property
    def body(self) -> dict[str, JsonValue]:
        return dict(self.model_extra or {})


type HubMessage = Annotated[
    HelloMessage
    | SyncMessage
    | ConnectionMessage
    | StateMessage
    | EventMessage
    | ResultMessage
    | ChannelMessage,
    Field(discriminator="type", description="Every message the hub sends on the socket."),
]

HUB_MESSAGES: TypeAdapter[HubMessage] = TypeAdapter(HubMessage)


# -- client → hub --


class CallMessage(_Wire):
    type: Literal["call"] = "call"
    id: int | str
    target: str = Field(
        description="An entity id, a connection id, or a hub operation's namespace."
    )
    op: str = Field(description="The operation id, such as `tapo.light.set`.")
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
    confirmed: bool = False


type ClientMessage = Annotated[
    CallMessage | ChannelMessage,
    Field(discriminator="type", description="Every message a client sends on the socket."),
]

CLIENT_MESSAGES: TypeAdapter[ClientMessage] = TypeAdapter(ClientMessage)
