"""`POST /api/pair` and `/api/pair/check`: pairing before a client has a token (§5.4)."""

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from shelter_core import ShelterError

from shelter.auth import Client, Clients, Pairing, PairingStatus
from shelter.caller import Role
from shelter.http.auth import Auth, set_token_cookie
from shelter.http.errors import http_error


class _Wire(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class PairStart(_Wire):
    name: str = Field(default="", max_length=100)


class PairCheck(_Wire):
    request_id: str
    secret: str
    # Clients that are not browsers; a browser gets the HttpOnly cookie only.
    want_token: bool = False


class ClientOut(_Wire):
    id: str
    name: str
    role: Role
    created_at: float
    last_seen_at: float | None


class PairStartOut(_Wire):
    request_id: str
    secret: str
    code: str
    expires_at: float
    approve_url: str | None


class PairCheckOut(_Wire):
    status: PairingStatus
    client: ClientOut | None = None
    token: str | None = None


def client_out(client: Client) -> ClientOut:
    return ClientOut(
        id=client.id,
        name=client.name,
        role=client.role,
        created_at=client.created_at,
        last_seen_at=client.last_seen_at,
    )


def pairing_router(pairing: Pairing, clients: Clients, auth: Auth) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.post("/pair")
    async def pair_start(request: Request, body: PairStart) -> PairStartOut:
        auth.check_origin(request)
        try:
            started = pairing.create(body.name)
        except ShelterError as err:
            raise http_error(err) from None
        base = auth.public_url
        return PairStartOut(
            request_id=started.id,
            secret=started.secret,
            code=started.code,
            expires_at=started.expires_at,
            approve_url=f"{base.rstrip('/')}/#/approve/{started.code}" if base else None,
        )

    @router.post("/pair/check", response_model_exclude_none=True)
    async def pair_check(request: Request, response: Response, body: PairCheck) -> PairCheckOut:
        try:
            checked = pairing.check(body.request_id, body.secret)
        except ShelterError as err:
            raise http_error(err) from None
        if checked.status != "approved" or checked.role is None:
            return PairCheckOut(status=checked.status)
        client, token = await clients.create(checked.name, checked.role)
        set_token_cookie(request, response, token)
        return PairCheckOut(
            status="approved",
            client=client_out(client),
            token=token if body.want_token else None,
        )

    return router
