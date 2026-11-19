"""The wire protocol's messages (§5.4): what goes over the WebSocket and the admin socket."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter
from shelter_core import ShelterError

from shelter.auth import Client
from shelter.caller import Role

# `restored`: the last known value from the DB, not yet confirmed by the plugin.
type EntityStatus = Literal["live", "offline", "restored"]
type RunStatus = Literal["starting", "running", "error", "stopped"]


class _Wire(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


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


class ErrorOut(_Wire):
    code: str
    message: str


def error_out(err: ShelterError) -> ErrorOut:
    """The one map from the error hierarchy to the wire."""
    return ErrorOut(code=err.code, message=str(err))


class StateOut(_Wire):
    # The entity type's fields; `type` on the entity names the model.
    value: dict[str, JsonValue] | None
    status: EntityStatus
    at: float


class EntityOut(_Wire):
    id: str
    connection: str
    plugin: str
    type: str
    name: str
    capabilities: list[str]
    options: dict[str, list[str]]
    guests: bool
    state: StateOut | None


class ConnectionOut(_Wire):
    id: str
    plugin: str
    name: str
    status: RunStatus
    health: Health


# -- hub → client --


class HelloMsg(_Wire):
    type: Literal["hello"] = "hello"
    client: ClientOut
    version: str


class SyncMsg(_Wire):
    """Everything this client may see, once, right after `hello`."""

    type: Literal["sync"] = "sync"
    connections: list[ConnectionOut]
    entities: list[EntityOut]


class ConnectionMsg(_Wire):
    """Replaces what the client knows of one connection and its entities. `connection` is
    None when it is gone, or no longer in this client's view."""

    type: Literal["connection"] = "connection"
    id: str
    connection: ConnectionOut | None
    entities: list[EntityOut]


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


WireMessage: TypeAdapter[HelloMsg | SyncMsg | ConnectionMsg | StateMsg | ResultMsg] = TypeAdapter(
    Annotated[
        HelloMsg | SyncMsg | ConnectionMsg | StateMsg | ResultMsg, Field(discriminator="type")
    ]
)


# -- client → hub --


class CallMsg(_Wire):
    type: Literal["call"] = "call"
    id: int | str
    op: str
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
    confirmed: bool = False
