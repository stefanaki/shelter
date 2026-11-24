"""Errors over HTTP: each answers with its class's status (`http_status`) and its message."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from shelter_core import ShelterError, http_status


def install_error_handler(app: FastAPI) -> None:
    """A route raises a `ShelterError`; the client gets its status and `{"detail": …}`."""

    async def handle(_: Request, err: Exception) -> JSONResponse:
        assert isinstance(err, ShelterError)
        return JSONResponse({"detail": str(err)}, status_code=http_status(err))

    app.add_exception_handler(ShelterError, handle)
