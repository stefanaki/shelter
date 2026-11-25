"""What notify's operations take and give, and the message a phone's service worker reads."""

from typing import Annotated

import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import AfterValidator, BaseModel, Field, field_validator

from shelter_notify.webpush import b64d

MAX_TEXT = 1000


def _url(value: str) -> str:
    try:
        httpx.URL(value)
    except httpx.InvalidURL:
        raise ValueError("not a URL") from None
    return value


type Endpoint = Annotated[
    str, Field(max_length=2000, pattern=r"^https://[^/\s]+/\S*$"), AfterValidator(_url)
]


class PushKeys(BaseModel):
    """The keys of a browser's `PushSubscription.toJSON()`."""

    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)

    @field_validator("p256dh")
    @classmethod
    def _point(cls, value: str) -> str:
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(value))
        except ValueError:
            raise ValueError("not a P-256 public key") from None
        return value

    @field_validator("auth")
    @classmethod
    def _secret(cls, value: str) -> str:
        try:
            ok = len(b64d(value)) == 16
        except ValueError:
            ok = False
        if not ok:
            raise ValueError("not a 16-byte secret")
        return value


class PushInfo(BaseModel):
    """The hub's key to subscribe with, and how many subscriptions the asking client has."""

    public_key: str
    subscribed: int


class PushSent(BaseModel):
    delivered: int


class PushMessage(BaseModel):
    """The payload a phone's service worker (`apps/web/src/sw.js`) shows."""

    title: str
    body: str
    url: str
