import hashlib
import hmac
import json
import os
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.forms import form_of
from shelter_core import (
    Caller,
    Connection,
    InvalidArguments,
    NotFound,
    OperationFailed,
    PermissionDenied,
    Plugin,
    Role,
    Settings,
)
from shelter_notify import PLUGIN
from shelter_notify.subscriptions import Subscription
from shelter_notify.webpush import b64d, b64e, raw_public
from supervision import SupervisedHub, supervising, until

SUBJECT = "mailto:home@example.org"


class Steps(Connection[Settings]):
    """Calls by name, as an automation's step does."""

    async def start(self) -> None:
        pass


STEPS = Plugin("steps", "Steps", Steps)


def _mac(key: bytes, data: bytes) -> bytes:
    return hmac.new(key, data, hashlib.sha256).digest()


class Browser:
    """One browser's push subscription, and its side of the decryption."""

    def __init__(self, endpoint: str) -> None:
        self.endpoint = endpoint
        self._key = ec.generate_private_key(ec.SECP256R1())
        self._auth = os.urandom(16)

    def subscription(self) -> dict[str, JsonValue]:
        """The arguments of `notify.subscribe`: `PushSubscription.toJSON()` without its
        `expirationTime`."""
        public = b64e(raw_public(self._key.public_key()))
        return {"endpoint": self.endpoint, "keys": {"p256dh": public, "auth": b64e(self._auth)}}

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

    def names(self) -> list[str]:
        return [n for n, _, _ in self.received]


@dataclass(frozen=True, slots=True)
class Home:
    hub: SupervisedHub

    async def phone(self, role: Role = "owner") -> Caller:
        """A newly paired client, as it calls."""
        client, _ = await self.hub.clients.create("Phone", role)
        return client.caller()

    async def call(self, op: str, caller: Caller | None = None, /, **args: JsonValue) -> Any:
        """`op` on the notify connection, as `caller` or the hub."""
        if caller is None:
            return await self.hub.call("notify", op, args, confirmed=True)
        return await self.hub.call("notify", op, args, caller, confirmed=True)

    async def subscribe(self, caller: Caller, browser: Browser) -> None:
        await self.call("notify.subscribe", caller, **browser.subscription())

    async def push(self, **args: JsonValue) -> Any:
        return await self.call("notify.push", **args)

    async def kept(self, client: str) -> int:
        stored = self.hub.store("notify").collection("subscriptions", Subscription)
        return await stored.count(group=client)


@asynccontextmanager
async def started_hub(tmp_path: Path, service: PushService) -> AsyncGenerator[Home]:
    """A hub with a notify connection. Entered again with the same `tmp_path`, it is the hub
    restarted."""
    transport = httpx.MockTransport(service.handle)
    plugins = [PLUGIN, STEPS]
    async with supervising(tmp_path, plugins, transport=transport) as hub:
        kept = {connection.id for connection in await hub.supervisor.list()}
        if "notify" not in kept:
            await hub.supervisor.add("notify", {"subject": SUBJECT})
        await hub.until_status("notify", "running")
        yield Home(hub)


@pytest.fixture
def service() -> PushService:
    return PushService()


@pytest.fixture
async def home(tmp_path: Path, service: PushService) -> AsyncIterator[Home]:
    async with started_hub(tmp_path, service) as running:
        yield running


def test_the_plugin_is_installed() -> None:
    assert PLUGIN in installed()
    assert "notify.push" in PLUGIN.operations


def test_only_push_is_a_tool_and_a_step() -> None:
    specs = PLUGIN.operations
    assert [op for op, spec in specs.items() if spec.meta.agent] == ["notify.push"]
    assert [op for op, spec in specs.items() if spec.meta.ui] == ["notify.push"]
    assert not any(spec.meta.guests for spec in specs.values())


async def test_a_phone_subscribes_and_gets_a_push(home: Home, service: PushService) -> None:
    phone = await home.phone()

    before = await home.call("notify.key", phone)
    await home.subscribe(phone, service.browser("kitchen"))
    after = await home.call("notify.key", phone)

    assert len(b64d(before.public_key)) == 65
    assert (before.subscribed, after.public_key, after.subscribed) == (0, before.public_key, 1)

    sent = await home.push(message="Washing machine done", title="Home")

    assert sent.delivered == 1
    [(name, payload, headers)] = service.received
    assert name == "kitchen"
    assert payload == {"title": "Home", "body": "Washing machine done", "url": "/"}
    assert headers["content-encoding"] == "aes128gcm"
    assert headers["ttl"] == "86400"
    assert headers["authorization"].endswith(f"k={before.public_key}")


async def test_the_key_is_made_once_and_kept(tmp_path: Path, service: PushService) -> None:
    keys: list[str] = []
    for _ in range(2):
        async with started_hub(tmp_path, service) as running:
            phone = await running.phone()
            keys.append((await running.call("notify.key", phone)).public_key)

    assert keys[0] == keys[1]


async def test_a_gone_subscription_is_forgotten(home: Home, service: PushService) -> None:
    phone = await home.phone()
    for name in ("kitchen", "old"):
        await home.subscribe(phone, service.browser(name))
    service.gone.add("old")

    sent = await home.push(message="Door open")
    assert sent.delivered == 1
    service.gone.clear()
    await home.push(message="Door closed")

    assert [p["body"] for p in service.to("kitchen")] == ["Door open", "Door closed"]
    assert service.to("old") == []


async def test_no_subscription_fails_the_push(home: Home, service: PushService) -> None:
    with pytest.raises(NotFound, match="no phone"):
        await home.push(message="Anyone?")

    await home.subscribe(await home.phone(), service.browser("gone"))
    service.gone.add("gone")
    with pytest.raises(NotFound):
        await home.push(message="Anyone?")


async def test_a_refusal_is_the_failure(home: Home, service: PushService) -> None:
    await home.subscribe(await home.phone(), service.browser("kitchen"))
    service.refusing = True
    with pytest.raises(OperationFailed, match=r"refused it \(403\)"):
        await home.push(message="Hello")


async def test_unsubscribe_and_test_reach_only_the_callers_devices(
    home: Home, service: PushService
) -> None:
    mine, theirs = await home.phone(), await home.phone()
    await home.subscribe(mine, service.browser("mine"))
    await home.subscribe(theirs, service.browser("theirs"))

    tested = await home.call("notify.test", mine, message="Test")
    await home.call("notify.unsubscribe", mine, endpoint="https://push.example/theirs")
    await home.call("notify.unsubscribe", mine, endpoint="https://push.example/mine")
    with pytest.raises(NotFound, match="no subscription"):
        await home.call("notify.test", mine, message="Test")
    theirs_info = await home.call("notify.key", theirs)

    assert tested.delivered == 1
    assert theirs_info.subscribed == 1
    assert service.names() == ["mine"]


async def test_a_subscription_must_look_like_one(home: Home, service: PushService) -> None:
    phone = await home.phone()
    good = service.browser("kitchen").subscription()
    keys = good["keys"]
    assert isinstance(keys, dict)
    bad: list[dict[str, JsonValue]] = [
        {**good, "endpoint": "http://push.example/kitchen"},
        {**good, "endpoint": "https://[::1/kitchen"},
        {**good, "keys": {**keys, "p256dh": b64e(b"\x04" + bytes(64))}},
        {**good, "keys": {**keys, "auth": b64e(b"short")}},
        {"endpoint": good["endpoint"]},
    ]
    for args in bad:
        with pytest.raises(InvalidArguments):
            await home.call("notify.subscribe", phone, **args)

    assert (await home.call("notify.key", phone)).subscribed == 0


async def test_guests_have_no_push(home: Home) -> None:
    guest = await home.phone("guest")

    with pytest.raises(PermissionDenied):
        await home.call("notify.key", guest)


async def test_only_a_paired_client_subscribes(home: Home, service: PushService) -> None:
    with pytest.raises(PermissionDenied, match="paired device"):
        await home.subscribe(Caller("owner", "admin socket"), service.browser("kitchen"))


async def test_a_revoked_clients_subscription_is_dropped(home: Home, service: PushService) -> None:
    kept, lost = await home.phone(), await home.phone()
    assert lost.client is not None
    lost_client = lost.client
    await home.subscribe(kept, service.browser("kept"))
    await home.subscribe(lost, service.browser("lost"))

    await home.hub.clients.revoke(lost_client)
    assert (await home.push(message="At once")).delivered == 1

    async def dropped() -> bool:
        return await home.kept(lost_client) == 0

    await until(dropped)
    await home.push(message="Hi")
    await home.call("notify.test", kept, message="Test")
    assert service.names() == ["kept", "kept", "kept"]


async def test_an_unpaired_clients_subscriptions_are_forgotten_at_start(
    home: Home, service: PushService
) -> None:
    kept, lost = await home.phone(), await home.phone()
    assert lost.client is not None
    await home.subscribe(kept, service.browser("kept"))
    await home.subscribe(lost, service.browser("lost"))
    await home.hub.supervisor.set_enabled("notify", False)
    await home.hub.until_status("notify", "stopped")
    await home.hub.clients.revoke(lost.client)

    await home.hub.supervisor.set_enabled("notify", True)
    await home.hub.until_status("notify", "running")

    assert await home.kept(lost.client) == 0
    assert (await home.push(message="Hi")).delivered == 1
    assert service.names() == ["kept"]


async def test_a_step_by_name_pushes(home: Home, service: PushService) -> None:
    await home.subscribe(await home.phone(), service.browser("phone"))
    steps = await home.hub.start("steps", "steps", Steps)

    await steps.hub.call("notify", "notify.push", {"message": "Laundry done"}, confirmed=True)

    assert service.to("phone") == [{"title": "Shelter", "body": "Laundry done", "url": "/"}]


async def test_a_multibyte_payload_over_the_record_limit_is_refused(
    home: Home, service: PushService
) -> None:
    await home.subscribe(await home.phone(), service.browser("phone"))
    # 1000 4-byte emoji + 100 4-byte emoji exceeds RFC 8188's 4079-byte single record.
    with pytest.raises(InvalidArguments, match="too large"):
        await home.push(message="🔥" * 1000, title="🔥" * 100)


def json_reasons(value: JsonValue) -> list[str]:
    """Why each node of a form falls back to JSON."""
    found: list[str] = []
    if isinstance(value, dict):
        if value.get("kind") == "json":
            found.append(str(value.get("reason")))
        for inner in value.values():
            found += json_reasons(inner)
    elif isinstance(value, list):
        for inner in value:
            found += json_reasons(inner)
    return found


def helps(value: JsonValue) -> list[str]:
    found: list[str] = []
    if isinstance(value, dict):
        if isinstance(text := value.get("help"), str):
            found.append(text)
        for inner in value.values():
            found += helps(inner)
    elif isinstance(value, list):
        for inner in value:
            found += helps(inner)
    return found


def test_its_settings_form_has_no_json_and_no_example_in_its_help() -> None:
    form = form_of(PLUGIN.settings)
    dumped = form.model_dump(mode="json")

    assert form.root.kind == "object"
    assert json_reasons(dumped) == []
    assert helps(dumped)
    for text in helps(dumped):
        assert "e.g." not in text and "`" not in text and "[{" not in text, text


def test_its_operations_forms_have_no_json() -> None:
    for spec in PLUGIN.operations.values():
        assert json_reasons(form_of(spec.args).model_dump(mode="json")) == [], spec.id
