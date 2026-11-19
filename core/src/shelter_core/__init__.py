"""The Shelter plugin SDK."""

from shelter_core.entities import Entity, EntityType, Option, Ref
from shelter_core.errors import (
    ConfirmationRequired,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PermissionDenied,
    PluginContractError,
    ShelterError,
    describe_error,
)
from shelter_core.settings import PublicSettings, Secret, Settings
from shelter_core.steps import Step

__all__ = [
    "ConfirmationRequired",
    "ConnectionUnavailable",
    "Entity",
    "EntityType",
    "InvalidArguments",
    "NotFound",
    "OperationFailed",
    "OperationTimeout",
    "Option",
    "PermissionDenied",
    "PluginContractError",
    "PublicSettings",
    "Ref",
    "Secret",
    "Settings",
    "ShelterError",
    "Step",
    "describe_error",
]
