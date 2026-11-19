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

__all__ = [
    "ConfirmationRequired",
    "ConnectionUnavailable",
    "InvalidArguments",
    "NotFound",
    "OperationFailed",
    "OperationTimeout",
    "PermissionDenied",
    "PluginContractError",
    "ShelterError",
    "describe_error",
]
