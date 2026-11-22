"""The Shelter plugin SDK."""

from shelter_core import audio, automation, media, tv, video
from shelter_core.connection import Connection, Entities, EntityHandle, Scope, Store
from shelter_core.contract import Contract
from shelter_core.entities import Entity, EntityType, Option, Range, Ref
from shelter_core.errors import (
    ConfigError,
    ConfirmationRequired,
    ConnectionUnavailable,
    InvalidArguments,
    Issue,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PermissionDenied,
    PluginContractError,
    ShelterError,
    describe_error,
)
from shelter_core.hub import (
    Body,
    Catalog,
    ChannelClient,
    ChannelHandler,
    Clients,
    EntityState,
    EntityStatus,
    Hub,
    Role,
    StateListener,
)
from shelter_core.oauth import OAuth, Pkce
from shelter_core.operations import (
    OperationMeta,
    OperationSpec,
    action,
    operation_meta,
    query,
    read_operation,
)
from shelter_core.pages import (
    Locale,
    LocalText,
    Page,
    Series,
    SeriesData,
    TableColumn,
    TableData,
    Text,
)
from shelter_core.plugin import Plugin
from shelter_core.processes import Processes, ProcessState, ProcessStatus
from shelter_core.routes import RouteCaller, Routes
from shelter_core.settings import PublicSettings, Secret, Settings
from shelter_core.steps import Step
from shelter_core.topics import TopicAllowed, TopicChanged, Topics
from shelter_core.values import Color, Percent, Timestamp, Value
from shelter_core.video import Streams

__all__ = [
    "Body",
    "Catalog",
    "ChannelClient",
    "ChannelHandler",
    "Clients",
    "Color",
    "ConfigError",
    "ConfirmationRequired",
    "Connection",
    "ConnectionUnavailable",
    "Contract",
    "Entities",
    "Entity",
    "EntityHandle",
    "EntityState",
    "EntityStatus",
    "EntityType",
    "Hub",
    "InvalidArguments",
    "Issue",
    "LocalText",
    "Locale",
    "NotFound",
    "OAuth",
    "OperationFailed",
    "OperationMeta",
    "OperationSpec",
    "OperationTimeout",
    "Option",
    "Page",
    "Percent",
    "PermissionDenied",
    "Pkce",
    "Plugin",
    "PluginContractError",
    "ProcessState",
    "ProcessStatus",
    "Processes",
    "PublicSettings",
    "Range",
    "Ref",
    "Role",
    "RouteCaller",
    "Routes",
    "Scope",
    "Secret",
    "Series",
    "SeriesData",
    "Settings",
    "ShelterError",
    "StateListener",
    "Step",
    "Store",
    "Streams",
    "TableColumn",
    "TableData",
    "Text",
    "Timestamp",
    "TopicAllowed",
    "TopicChanged",
    "Topics",
    "Value",
    "action",
    "audio",
    "automation",
    "describe_error",
    "media",
    "operation_meta",
    "query",
    "read_operation",
    "tv",
    "video",
]
