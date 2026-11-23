"""What the `notify` plugin's routes take and give (`/api/notify/…`)."""

from typing import Annotated

import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import BaseModel, Field, field_validator

from shelter.notify.webpush import b64d

MAX_TEXT = 1000


class PushKeys(BaseModel):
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


class PushSubscriptionIn(BaseModel):
    """A browser's `PushSubscription.toJSON()`; other fields are ignored."""

    endpoint: Annotated[str, Field(max_length=2000, pattern=r"^https://[^/\s]+/\S*$")]
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _url(cls, value: str) -> str:
        try:
            httpx.URL(value)
        except httpx.InvalidURL:
            raise ValueError("not a URL") from None
        return value


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(max_length=2000)


class PushTestIn(BaseModel):
    """The text of a test notification, in the device's language."""

    message: str = Field(min_length=1, max_length=200)


class PushInfo(BaseModel):
    """The hub's key to subscribe with, and how many subscriptions this client has."""

    public_key: str
    subscribed: int


class PushSent(BaseModel):
    delivered: int
