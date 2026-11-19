"""The one map from the error hierarchy to HTTP statuses."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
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


def http_status(err: ShelterError) -> int:
    return next((s for cls, s in _STATUS.items() if isinstance(err, cls)), 500)


def install_error_handler(app: FastAPI) -> None:
    """A route raises a `ShelterError`; the client gets its status and `{"detail": …}`."""

    async def handle(_: Request, err: Exception) -> JSONResponse:
        assert isinstance(err, ShelterError)
        return JSONResponse({"detail": str(err)}, status_code=http_status(err))

    app.add_exception_handler(ShelterError, handle)
