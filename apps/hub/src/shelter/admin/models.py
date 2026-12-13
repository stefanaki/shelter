from typing import ClassVar

from pydantic import BaseModel, ConfigDict, JsonValue
from shelter_core import FormSpec

from shelter.wire import ConnectionOut


class _Out(BaseModel):
    # Defaults required in the schema: the hub always sends every field.
    model_config: ClassVar[ConfigDict] = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class SettingsOut(_Out):
    """A connection's settings for its form. Secret values never leave the hub."""

    values: dict[str, JsonValue]
    secrets_set: list[str]


class SetupOut(_Out):
    """A setup action of a connection: a button whose text is the description."""

    op: str
    description: str


class ConnectionAdminOut(ConnectionOut):
    """What an owner manages of a connection."""

    # The name its owner gave it, and the one it has without (`name` is the one it has).
    own_name: str | None
    default_name: str
    enabled: bool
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
