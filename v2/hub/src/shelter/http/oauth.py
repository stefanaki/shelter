"""`GET /api/oauth/<plugin>/callback`: the provider sends the browser back here (§4.6)."""

from html import escape

from fastapi import APIRouter, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from shelter_core import ShelterError

from shelter.http.errors import http_status
from shelter.oauth import Logins, callback_path

# The shell's settings, where the owner started the login.
_DONE = "/#/settings"


def oauth_router(logins: Logins) -> APIRouter:
    """A person reads the answer in a browser: an error is a page, not JSON."""
    router = APIRouter()

    @router.get(callback_path("{plugin}"))
    async def oauth_callback(request: Request, plugin: str) -> Response:
        try:
            await logins.finish(plugin, dict(request.query_params))
        except ShelterError as err:
            return HTMLResponse(_page(str(err)), status_code=http_status(err))
        return RedirectResponse(_DONE, status_code=303)

    return router


def _page(message: str) -> str:
    return (
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
        "<title>Login failed</title><body style='font-family:sans-serif;padding:2rem'>"
        f"<h1>Login failed</h1><p>{escape(message)}</p><p><a href='{_DONE}'>Back</a></p>"
    )
