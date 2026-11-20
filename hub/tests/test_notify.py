"""The notify plugin (§6.4): Web Push encryption and VAPID, subscriptions through its
routes, and `notify.push` to a push service double."""

import asyncio
import contextlib
import hashlib
import hmac
import json
import os
from collections.abc import AsyncGenerator, AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from live import NOTES, WAIT, Running, serve
from shelter.automation import PLUGIN as AUTOMATION
from shelter.caller import Caller
from shelter.config import Config
from shelter.discovery import installed
from shelter.notify import PLUGIN
from shelter.notify.webpush import (
    b64d,
    b64e,
    content_keys,
    encrypt,
    private_key_from,
    raw_public,
    vapid_authorization,
)
from shelter_core import NotFound, OperationFailed

OWNER = Caller("owner", "test")

# RFC 8291, Appendix A.
PLAINTEXT = b64d("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24")
AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
AS_PUBLIC = (
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
)
UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
UA_PUBLIC = (
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
)
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
CEK = "oIhVW04MRdy2XN9CiKLxTg"
NONCE = "4h_95klXJ5E_qnoN"
HEADER = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWA"
    "mS6TlzAC8wEqKK6PBru3jl7A8"
)


def test_encryption_matches_rfc_8291s_example() -> None:
    assert PLAINTEXT == b"When I grow up, I want to be a watermelon"
    sender = private_key_from(b64d(AS_PRIVATE))
    cek, nonce = content_keys(sender, b64d(UA_PUBLIC), b64d(AUTH), b64d(SALT))
    assert (b64e(cek), b64e(nonce)) == (CEK, NONCE)

    body = encrypt(PLAINTEXT, b64d(UA_PUBLIC), b64d(AUTH), sender=sender, salt=b64d(SALT))
    header = b64d(HEADER)
    assert len(header) == 86 and body.startswith(header)
    assert b64e(body[21:86]) == AS_PUBLIC

    # The browser's side: its own key, the sender's public key from the header.
    receiver = private_key_from(b64d(UA_PRIVATE))
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), body[21:86])
    secret = receiver.exchange(ec.ECDH(), peer)
    assert b64e(secret) == "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs"
    assert AESGCM(cek).decrypt(nonce, body[86:], None) == PLAINTEXT + b"\x02"


def test_vapid_token_is_signed_for_the_push_service() -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    auth = vapid_authorization(
        "https://fcm.googleapis.com/fcm/send/abc", key, "mailto:x@y", now=1000
    )
    token, k = auth.removeprefix("vapid t=").split(", k=")
    head, claims, sig = token.split(".")
    assert json.loads(b64d(claims)) == {
        "aud": "https://fcm.googleapis.com",
        "exp": 1000 + 43200,
        "sub": "mailto:x@y",
    }
    raw = b64d(sig)
    der = encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:]))
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(k))
    public.verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))


def _mac(key: bytes, data: bytes) -> bytes:
    return hmac.new(key, data, hashlib.sha256).digest()


class Browser:
    """One browser's push subscription, and its side of the decryption."""

    def __init__(self, endpoint: str) -> None:
        self.endpoint = endpoint
        self._key = ec.generate_private_key(ec.SECP256R1())
        self._auth = os.urandom(16)

    def subscription(self) -> dict[str, Any]:
        public = b64e(raw_public(self._key.public_key()))
        return {
            "endpoint": self.endpoint,
            "expirationTime": None,
            "keys": {"p256dh": public, "auth": b64e(self._auth)},
        }

    def read(self, body: bytes) -> dict[str, Any]:
        salt, sender = body[:16], body[21:86]
        ua_public = raw_public(self._key.public_key())
        peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender)
        prk_key = _mac(self._auth, self._key.exchange(ec.ECDH(), peer))
        ikm = _mac(prk_key, b"WebPush: info\x00" + ua_public + sender + b"\x01")
        prk = _mac(salt, ikm)
        cek = _mac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
        nonce = _mac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
        plain = AESGCM(cek).decrypt(nonce, body[86:], None)
        assert plain.endswith(b"\x02")
        payload: dict[str, Any] = json.loads(plain[:-1])
        return payload


class PushService:
    """The push service double: 201 for a known endpoint, 410 for one it forgot, 403 for
    any while `refusing`."""

    def __init__(self) -> None:
        self.browsers: dict[str, Browser] = {}
        self.gone: set[str] = set()
        self.refusing = False
        self.received: list[tuple[str, dict[str, Any], httpx.Headers]] = []

    def browser(self, name: str) -> Browser:
        browser = self.browsers[name] = Browser(f"https://push.example/{name}")
        return browser

    def handle(self, request: httpx.Request) -> httpx.Response:
        name = request.url.path.removeprefix("/")
        if self.refusing:
            return httpx.Response(403, text="bad token")
        if name in self.gone or name not in self.browsers:
            return httpx.Response(410)
        payload = self.browsers[name].read(request.content)
        self.received.append((name, payload, request.headers))
        return httpx.Response(201)

    def to(self, name: str) -> list[dict[str, Any]]:
        return [payload for n, payload, _ in self.received if n == name]


@contextlib.asynccontextmanager
async def hub(tmp_path: Path, service: PushService) -> AsyncGenerator[Running]:
    config = Config(plugins={"notify": {"subject": "mailto:home@example.org"}})
    transport = httpx.MockTransport(service.handle)
    async with serve(tmp_path, [NOTES, PLUGIN, AUTOMATION], config, transport=transport) as running:
        for connection in ("notify", "automation"):
            await until_status(running, connection, "running")
        yield running


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


@pytest.fixture
def service() -> PushService:
    return PushService()


@pytest.fixture
async def home(tmp_path: Path, service: PushService) -> AsyncIterator[Running]:
    async with hub(tmp_path, service) as running:
        yield running


async def phone(running: Running, role: str = "owner") -> httpx.AsyncClient:
    token = await running.token(role)
    headers = {"Authorization": f"Bearer {token}"}
    return httpx.AsyncClient(base_url=running.base, headers=headers, timeout=WAIT)


async def run(running: Running, op: str, **args: Any) -> Any:
    return await running.hub.operations.run(op, args, OWNER, confirmed=True)


async def push(running: Running, **args: Any) -> Any:
    return await run(running, "notify.push", **args)


def test_the_plugin_ships_with_the_hub() -> None:
    assert PLUGIN in installed()
    assert PLUGIN.single
    assert "notify.push" in PLUGIN.operations


async def test_a_phone_subscribes_and_gets_a_push(home: Running, service: PushService) -> None:
    browser = service.browser("kitchen")
    async with await phone(home) as client:
        before = (await client.get("/api/notify/subscriptions")).json()
        subscribed = await client.post("/api/notify/subscribe", json=browser.subscription())
        after = (await client.get("/api/notify/subscriptions")).json()

    assert subscribed.status_code == 204
    assert len(b64d(before["public_key"])) == 65
    assert (before["subscribed"], after) == (0, {**before, "subscribed": 1})

    sent = await push(home, message="Washing machine done", title="Home")

    assert sent.delivered == 1
    [(name, payload, headers)] = service.received
    assert name == "kitchen"
    assert payload == {"title": "Home", "body": "Washing machine done", "url": "/"}
    assert headers["content-encoding"] == "aes128gcm"
    assert headers["ttl"] == "86400"
    assert headers["authorization"].endswith(f"k={before['public_key']}")


async def test_the_key_is_made_once_and_kept(tmp_path: Path, service: PushService) -> None:
    keys: list[str] = []
    for _ in range(2):
        async with hub(tmp_path, service) as running, await phone(running) as client:
            keys.append((await client.get("/api/notify/subscriptions")).json()["public_key"])

    assert keys[0] == keys[1]


async def test_a_gone_subscription_is_forgotten(home: Running, service: PushService) -> None:
    async with await phone(home) as client:
        for name in ("kitchen", "old"):
            await client.post("/api/notify/subscribe", json=service.browser(name).subscription())
    service.gone.add("old")

    sent = await push(home, message="Door open")
    assert sent.delivered == 1
    service.gone.clear()
    await push(home, message="Door closed")

    assert [p["body"] for p in service.to("kitchen")] == ["Door open", "Door closed"]
    assert service.to("old") == []


async def test_no_subscription_fails_the_push(home: Running, service: PushService) -> None:
    with pytest.raises(NotFound, match="no phone"):
        await push(home, message="Anyone?")

    async with await phone(home) as client:
        await client.post("/api/notify/subscribe", json=service.browser("gone").subscription())
    service.gone.add("gone")
    with pytest.raises(NotFound):
        await push(home, message="Anyone?")


async def test_a_refusal_is_the_failure(home: Running, service: PushService) -> None:
    async with await phone(home) as client:
        await client.post("/api/notify/subscribe", json=service.browser("kitchen").subscription())
    service.refusing = True
    with pytest.raises(OperationFailed, match=r"refused it \(403\)"):
        await push(home, message="Hello")


MINE, THEIRS = "https://push.example/mine", "https://push.example/theirs"


async def test_unsubscribe_and_test_reach_only_the_callers_devices(
    home: Running, service: PushService
) -> None:
    async with await phone(home) as mine, await phone(home) as theirs:
        await mine.post("/api/notify/subscribe", json=service.browser("mine").subscription())
        await theirs.post("/api/notify/subscribe", json=service.browser("theirs").subscription())

        tested = await mine.post("/api/notify/test", json={"message": "Test"})
        foreign = await mine.post("/api/notify/unsubscribe", json={"endpoint": THEIRS})
        dropped = await mine.post("/api/notify/unsubscribe", json={"endpoint": MINE})
        untested = await mine.post("/api/notify/test", json={"message": "Test"})
        theirs_info = (await theirs.get("/api/notify/subscriptions")).json()

    assert (tested.status_code, tested.json()) == (200, {"delivered": 1})
    assert (foreign.status_code, dropped.status_code) == (204, 204)
    assert untested.status_code == 404
    assert "no subscription" in untested.json()["detail"]
    assert theirs_info["subscribed"] == 1
    assert [n for n, _, _ in service.received] == ["mine"]


async def test_a_subscription_must_look_like_one(home: Running, service: PushService) -> None:
    good = service.browser("kitchen").subscription()
    bad = [
        {**good, "endpoint": "http://push.example/kitchen"},
        {**good, "endpoint": "https://[::1/kitchen"},
        {**good, "keys": {**good["keys"], "p256dh": b64e(b"\x04" + bytes(64))}},
        {**good, "keys": {**good["keys"], "auth": b64e(b"short")}},
        {"endpoint": good["endpoint"]},
    ]
    async with await phone(home) as client:
        answers = [(await client.post("/api/notify/subscribe", json=b)).status_code for b in bad]
        count = (await client.get("/api/notify/subscriptions")).json()["subscribed"]

    assert answers == [400] * 5
    assert count == 0


async def test_guests_have_no_push(home: Running) -> None:
    async with await phone(home, "guest") as client:
        response = await client.get("/api/notify/subscriptions")

    assert response.status_code == 403


async def test_an_unpaired_clients_subscriptions_are_forgotten(
    home: Running, service: PushService
) -> None:
    async with await phone(home) as kept, await phone(home) as lost:
        await kept.post("/api/notify/subscribe", json=service.browser("kept").subscription())
        await lost.post("/api/notify/subscribe", json=service.browser("lost").subscription())
        lost_client = await home.hub.clients.authenticate(lost.headers["authorization"][7:])
        assert lost_client is not None
        await home.hub.clients.revoke(lost_client.id)
        await push(home, message="Hi")
        await kept.post("/api/notify/test", json={"message": "Test"})

    assert [n for n, _, _ in service.received] == ["kept", "kept"]


async def test_an_automation_step_pushes(home: Running, service: PushService) -> None:
    async with await phone(home) as client:
        await client.post("/api/notify/subscribe", json=service.browser("phone").subscription())
    step = {"op": "notify.push", "args": {"message": "Laundry done", "title": "Home"}}
    saved = await run(home, "automation.save", name="Laundry", steps=[step])

    done = await run(home, "automation.run", automation=saved["saved"])

    assert done.outcome == "ok"
    assert service.to("phone") == [{"title": "Home", "body": "Laundry done", "url": "/"}]
