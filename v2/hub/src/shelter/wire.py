"""The wire protocol's messages (§5.4): what goes over the WebSocket and the admin socket."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter
from shelter_core import EntityStatus as EntityStatus
from shelter_core import InvalidArguments, Locale, ShelterError

from shelter.auth import Client, PairingRequest
from shelter.caller import Role
from shelter.forms import FormSpec

type RunStatus = Literal["starting", "running", "error", "stopped"]


class _Wire(BaseModel):
    # Defaults required in the schema: the hub always sends every field.
    model_config = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class Health(_Wire):
    level: Literal["ok", "degraded", "error"]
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
    """One problem at its place in the arguments or settings (`shelter_core.Issue`)."""

    loc: list[str | int]
    type: str
    message: str
    ctx: dict[str, JsonValue]


class ErrorOut(_Wire):
    code: str
    message: str
    # Empty for every error but `invalid_arguments` from a validated value.
    issues: list[IssueOut]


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


class StateOut(_Wire):
    # The entity type's fields; `type` on the entity names the model.
    value: dict[str, JsonValue] | None
    status: EntityStatus
    at: float


class RangeOut(_Wire):
    """Integer bounds, both included."""

    min: int
    max: int


class EntityOut(_Wire):
    id: str
    connection: str
    plugin: str
    type: str
    name: str
    capabilities: list[str]
    options: dict[str, list[str]]
    ranges: dict[str, RangeOut]
    guests: bool
    state: StateOut | None


class UiOut(_Wire):
    """A plugin's built UI module: the URLs of its entry and its CSS."""

    entry: str
    css: list[str]


class ConnectionOut(_Wire):
    id: str
    plugin: str
    name: str
    status: RunStatus
    health: Health
    # Its plugin's UI; None draws the shell's fallback.
    ui: UiOut | None


class PageOut(_Wire):
    """A page drawn by its connection's plugin UI."""

    # `<connection>.<local id>`
    id: str
    connection: str
    # One string, or one per locale.
    title: str | dict[str, str]
    icon: str | None
    # The entities on it that this client sees.
    entities: list[str]
    # The operation ids of its queries.
    queries: list[str]


class SettingsOut(_Wire):
    """A connection's settings for its form. Secret values never leave the hub."""

    values: dict[str, JsonValue]
    secrets_set: list[str]


class ConnectionAdminOut(ConnectionOut):
    """What an owner manages of a connection."""

    enabled: bool
    # Shipped with the hub: settings from config.toml, not editable.
    single: bool
    settings: SettingsOut
    # Local entity id -> the owner's guest visibility override (D10).
    guests: dict[str, bool]


class PluginOut(_Wire):
    id: str
    name: str
    single: bool
    # Its settings form, as the SDK draws it (§4.1).
    form: FormSpec
    # Its connections log in to an account: `connections.oauth_start`.
    oauth: bool


class SuggestionOut(_Wire):
    """A value a plugin suggests for a settings field (`connections.suggest`)."""

    value: str
    label: str
    detail: str | None


class OAuthStartOut(_Wire):
    # The provider's login page; the callback returns the browser to the settings.
    url: str


# -- hub → client --


class HelloMsg(_Wire):
    type: Literal["hello"] = "hello"
    client: ClientOut
    version: str
    locale: Locale


class SyncMsg(_Wire):
    """Everything this client may see, once, right after `hello`."""

    type: Literal["sync"] = "sync"
    connections: list[ConnectionOut]
    entities: list[EntityOut]
    pages: list[PageOut]


class ConnectionMsg(_Wire):
    """Replaces what the client knows of one connection, its entities and its pages.
    `connection` is None when it is gone, or no longer in this client's view."""

    type: Literal["connection"] = "connection"
    id: str
    connection: ConnectionOut | None
    entities: list[EntityOut]
    pages: list[PageOut]


class StateMsg(_Wire):
    type: Literal["state"] = "state"
    id: str
    value: dict[str, JsonValue] | None
    status: EntityStatus
    at: float


class ResultMsg(_Wire):
    """The answer to a `call`. Its state changes arrive separately, before or after it."""

    type: Literal["result"] = "result"
    id: int | str
    ok: bool
    result: JsonValue = None
    error: ErrorOut | None = None


class ChannelMsg(BaseModel):
    """A message on a channel, both ways. Its body is the extra fields. `id` marks a request
    from the hub; the client's answer names it as `reply`."""

    model_config = ConfigDict(extra="allow", frozen=True)

    type: Literal["channel"] = "channel"
    channel: str
    id: int | None = None
    reply: int | None = None

    @property
    def body(self) -> dict[str, JsonValue]:
        return dict(self.model_extra or {})


type HubMessage = HelloMsg | SyncMsg | ConnectionMsg | StateMsg | ResultMsg | ChannelMsg

WireMessage: TypeAdapter[HubMessage] = TypeAdapter(
    Annotated[HubMessage, Field(discriminator="type")]
)


# -- client → hub --


class CallMsg(_Wire):
    type: Literal["call"] = "call"
    id: int | str
    op: str
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
    confirmed: bool = False


type ClientMessage = CallMsg | ChannelMsg

ClientMessages: TypeAdapter[ClientMessage] = TypeAdapter(
    Annotated[ClientMessage, Field(discriminator="type")]
)
