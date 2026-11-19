"""The one map from the error hierarchy to HTTP statuses."""

from fastapi import HTTPException
from shelter_core import (
    ConfirmationRequired,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationTimeout,
    PermissionDenied,
    ShelterError,
)

_STATUS: dict[type[ShelterError], int] = {
    NotFound: 404,
    InvalidArguments: 400,
    PermissionDenied: 403,
    ConfirmationRequired: 409,
    ConnectionUnavailable: 503,
    OperationTimeout: 504,
}


def http_error(err: ShelterError) -> HTTPException:
    status = next((s for cls, s in _STATUS.items() if isinstance(err, cls)), 500)
    return HTTPException(status, str(err))
