"""What the kernel's operations return to an owner."""

from pydantic import BaseModel, ConfigDict, JsonValue
from shelter_core import Role

from shelter.auth import Client, PairingRequest
from shelter.forms import FormSpec
from shelter.supervisor import HealthLevel, RunStatus


class _Out(BaseModel):
    # Defaults required in the schema: the hub always sends every field.
    model_config = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class Health(_Out):
    level: HealthLevel
    problem: str | None = None


class SettingsOut(_Out):
    """A connection's settings for its form. Secret values never leave the hub."""

    values: dict[str, JsonValue]
    secrets_set: list[str]


class SetupOut(_Out):
    """A setup action of a connection: a button whose text is the description."""

    op: str
    description: str


class ConnectionAdminOut(_Out):
    """What an owner manages of a connection."""

    id: str
    plugin: str
    # The plugin's name, or its id when it is not installed.
    name: str
    enabled: bool
    status: RunStatus
    health: Health
    settings: SettingsOut
    # Local entity id -> the owner's guest visibility override.
    guests: dict[str, bool]
    setup: list[SetupOut]


class PluginOut(_Out):
    id: str
    name: str
    # The settings form to add a connection of it, as the SDK draws it.
    form: FormSpec


class SuggestionOut(_Out):
    """A value a plugin suggests for a settings field (`connections.suggest`)."""

    value: str
    label: str
    detail: str | None


class ClientOut(_Out):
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


class PendingOut(_Out):
    """A pairing request waiting for an owner. Its secret stays with the client."""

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
