import asyncio
import json
import time
from collections.abc import Mapping
from typing import Annotated, ClassVar

import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import Field
from shelter_core import (
    Caller,
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    InvalidArguments,
    NotFound,
    OperationFailed,
    PermissionDenied,
    ShelterError,
    action,
    describe_error,
    query,
)

from shelter_notify.models import MAX_TEXT, Endpoint, PushInfo, PushKeys, PushMessage, PushSent
from shelter_notify.settings import NotifySettings
from shelter_notify.subscriptions import Gone, Outcome, Refused, Subscription, SubscriptionStore
from shelter_notify.webpush import (
    MAX_PLAINTEXT,
    b64d,
    b64e,
    encrypt,
    private_key_from,
    private_key_raw,
    raw_public,
    vapid_authorization,
)

KEY = "vapid_key"
# A phone that is off gets it within a day, or not at all.
TTL = 24 * 3600
NO_PHONE = "no phone has notifications switched on"


class Notify(Connection[NotifySettings]):
    send_seconds: ClassVar[float] = 15.0

    def __init__(self, host: ConnectionHost[NotifySettings]) -> None:
        super().__init__(host)
        self._subscriptions = SubscriptionStore(self.store)
        self._key: ec.EllipticCurvePrivateKey | None = None

    async def start(self) -> None:
        self._key = await self._load_key()
        self.hub.clients.watch_revoked(self._revoked)
        paired = {client.id for client in self.hub.clients.paired()}
        for client in await self._subscriptions.forget_unpaired(paired):
            self.log.info("forgot the push subscriptions of unpaired client %s", client)

    async def _load_key(self) -> ec.EllipticCurvePrivateKey:
        # Made once and kept: a new key would leave every browser's subscription useless.
        stored = await self.store.get(KEY)
        if isinstance(stored, str) and stored:
            return private_key_from(b64d(stored))
        key = ec.generate_private_key(ec.SECP256R1())
        await self.store.set(KEY, b64e(private_key_raw(key)))
        self.log.info("made the hub's push key")
        return key

    def _revoked(self, client: str) -> None:
        self.spawn(self._forget(client))

    async def _forget(self, client: str) -> None:
        # A failure must not crash the connection; sending skips the client anyway, and the
        # next start forgets it.
        try:
            await self._subscriptions.forget_client(client)
        except ShelterError as err:
            self.log.warning("could not forget the push subscriptions of %s: %s", client, err)
            return
        self.log.info("forgot the push subscriptions of unpaired client %s", client)

    @action(
        "Send a push notification to the owners' phones (those with notifications switched "
        "on), e.g. when the person asks to be sent something. It arrives even with the app "
        "closed. `message` is the text; `title` is optional (default: Shelter).",
        timeout=30.0,
    )
    async def push(
        self,
        message: Annotated[str, Field(min_length=1, max_length=MAX_TEXT)],
        title: Annotated[str, Field(max_length=100)] | None = None,
    ) -> PushSent:
        return PushSent(delivered=await self._send(message, title))

    # -- this device's push, for the shell's settings -------------------------------------

    @query("The hub's push key, and how many subscriptions this device has", ui=False)
    async def key(self, caller: Caller) -> PushInfo:
        mine = await self._subscriptions.subscriptions(_client(caller))
        public = b64e(raw_public(self._started_key().public_key()))
        return PushInfo(public_key=public, subscribed=len(mine))

    @action("Send this device's notifications here", agent=False, ui=False)
    async def subscribe(self, endpoint: Endpoint, keys: PushKeys, caller: Caller) -> None:
        await self._subscriptions.put(_client(caller), endpoint, keys.p256dh, keys.auth)

    @action("Stop this device's notifications here", agent=False, ui=False)
    async def unsubscribe(
        self, endpoint: Annotated[str, Field(max_length=2000)], caller: Caller
    ) -> None:
        await self._subscriptions.remove(_client(caller), endpoint)

    @action(
        "Send a test notification to this device, with its text in the device's language",
        agent=False,
        ui=False,
        timeout=30.0,
    )
    async def test(
        self, message: Annotated[str, Field(min_length=1, max_length=200)], caller: Caller
    ) -> PushSent:
        return PushSent(delivered=await self._send(message, None, client=_client(caller)))

    # -- sending ------------------------------------------------------------------------

    async def _send(self, message: str, title: str | None, *, client: str | None = None) -> int:
        """Send to every subscription, or one client's. Returns how many got it. None
        getting it fails: `OperationFailed` with the service's reason, else `NotFound`."""
        key = self._started_key()
        paired = {known.id for known in self.hub.clients.paired() if known.role == "owner"}
        # A client revoked a moment ago may still have its subscriptions.
        subscriptions = [
            sub for sub in await self._subscriptions.subscriptions(client) if sub.client in paired
        ]
        payload = PushMessage(title=title or "Shelter", body=message, url="/")
        body = json.dumps(payload.model_dump(), ensure_ascii=False).encode()
        if len(body) > MAX_PLAINTEXT:
            raise InvalidArguments("the notification payload is too large for Web Push")
        async with asyncio.TaskGroup() as group:
            tasks = {
                sub.id: group.create_task(self._send_one(sub, body, key)) for sub in subscriptions
            }
        outcomes: Mapping[str, Outcome] = {sub_id: t.result() for sub_id, t in tasks.items()}
        await self._subscriptions.forget_gone(outcomes)
        delivered = sum(1 for outcome in outcomes.values() if outcome is None)
        if delivered == 0:
            why = next((o.why for o in outcomes.values() if isinstance(o, Refused)), None)
            if why is not None:
                raise OperationFailed(f"the notification did not go out: {why}")
            raise NotFound(NO_PHONE if client is None else "this device has no subscription")
        return delivered

    async def _send_one(
        self, sub: Subscription, body: bytes, key: ec.EllipticCurvePrivateKey
    ) -> Outcome:
        try:
            data = encrypt(body, b64d(sub.p256dh), b64d(sub.auth))
            headers = {
                "Authorization": vapid_authorization(
                    sub.endpoint, key, self.settings.subject, time.time()
                ),
                "Content-Encoding": "aes128gcm",
                "Content-Type": "application/octet-stream",
                "TTL": str(TTL),
                "Urgency": "high",
            }
            async with asyncio.timeout(self.send_seconds):
                reply = await self.http.post(sub.endpoint, content=data, headers=headers)
        except ValueError as err:
            self.log.warning("bad push subscription %s for client %s: %s", sub.id, sub.client, err)
            return Refused(f"invalid subscription keys: {err}")
        except (httpx.HTTPError, httpx.InvalidURL, TimeoutError) as err:
            return Refused(f"the push service did not answer: {describe_error(err)}")
        if reply.status_code in (404, 410):
            self.log.info("a push subscription of client %s is gone; forgotten", sub.client)
            return Gone()
        if reply.status_code >= 400:
            self.log.warning(
                "push to %s refused: %s %s", reply.url.host, reply.status_code, reply.text[:200]
            )
            return Refused(f"the push service refused it ({reply.status_code})")
        return None

    def _started_key(self) -> ec.EllipticCurvePrivateKey:
        if self._key is None:
            raise ConnectionUnavailable("notify has not started")
        return self._key


def _client(caller: Caller) -> str:
    """The paired client a device's push belongs to."""
    if caller.client is None:
        raise PermissionDenied("only a paired device has push notifications")
    return caller.client
