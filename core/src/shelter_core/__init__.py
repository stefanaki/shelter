"""The Shelter plugin SDK."""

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

__all__ = [
    "ConfirmationRequired",
    "ConnectionUnavailable",
    "InvalidArguments",
    "NotFound",
    "OperationFailed",
    "OperationTimeout",
    "PermissionDenied",
    "PluginContractError",
    "PublicSettings",
    "Secret",
    "Settings",
    "ShelterError",
    "describe_error",
]
