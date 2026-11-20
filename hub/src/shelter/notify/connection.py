"""The notify connection: the hub as its own Web Push sender (§6.4).

Browsers subscribe with the hub's VAPID public key through the plugin's routes. Each message
is encrypted for its subscriber and posted to the subscription's endpoint (FCM for Chrome).
"""

import asyncio
import json
import time
from collections.abc import Mapping
from typing import Annotated, ClassVar

import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import Field
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    NotFound,
    OperationFailed,
    RouteCaller,
    Scope,
    action,
    describe_error,
)

from shelter.notify.models import (
    MAX_TEXT,
    PushInfo,
    PushSent,
    PushSubscriptionIn,
    PushTestIn,
    PushUnsubscribeIn,
)
from shelter.notify.settings import NotifySettings
from shelter.notify.store import Gone, Outcome, Refused, Subscription, SubscriptionStore
from shelter.notify.webpush import (
    b64d,
    b64e,
    encrypt,
    private_key_from,
    private_key_raw,
    raw_public,
    vapid_authorization,
)
from shelter.scope import hub_database

KEY = "vapid_key"
# A phone that is off gets it within a day, or not at all.
TTL = 24 * 3600
NO_PHONE = "no phone has notifications switched on"


class Notify(Connection[NotifySettings]):
    send_seconds: ClassVar[float] = 15.0

    def __init__(self, scope: Scope, settings: NotifySettings) -> None:
        super().__init__(scope, settings)
        self._subscriptions = SubscriptionStore(hub_database(scope))
        self._key: ec.EllipticCurvePrivateKey | None = None
        self.routes.get("subscriptions", self._info)
        self.routes.post("subscribe", self._subscribe, body=PushSubscriptionIn)
        self.routes.post("unsubscribe", self._unsubscribe, body=PushUnsubscribeIn)
        self.routes.post("test", self._test, body=PushTestIn, timeout=30.0)

    async def start(self) -> None:
        self._key = await self._load_key()
        await self._forget_unpaired()

    async def _load_key(self) -> ec.EllipticCurvePrivateKey:
        # Made once and kept: a new key would leave every browser's subscription useless.
        stored = await self.store.get(KEY)
        if isinstance(stored, str) and stored:
            return private_key_from(b64d(stored))
        key = ec.generate_private_key(ec.SECP256R1())
        await self.store.set(KEY, b64e(private_key_raw(key)))
        self.log.info("made the hub's push key")
        return key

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
        delivered = await self._send(message, title)
        return PushSent(delivered=delivered)

    # -- routes -------------------------------------------------------------------------

    async def _info(self, caller: RouteCaller) -> PushInfo:
        mine = await self._subscriptions.subscriptions(caller.client)
        public = b64e(raw_public(self._started_key().public_key()))
        return PushInfo(public_key=public, subscribed=len(mine))

    async def _subscribe(self, caller: RouteCaller, body: PushSubscriptionIn) -> None:
        await self._subscriptions.put(
            caller.client, body.endpoint, body.keys.p256dh, body.keys.auth, time.time()
        )

    async def _unsubscribe(self, caller: RouteCaller, body: PushUnsubscribeIn) -> None:
        await self._subscriptions.remove(caller.client, body.endpoint)

    async def _test(self, caller: RouteCaller, body: PushTestIn) -> PushSent:
        delivered = await self._send(body.message, None, client=caller.client)
        return PushSent(delivered=delivered)

    # -- sending ------------------------------------------------------------------------

    async def _send(self, message: str, title: str | None, *, client: str | None = None) -> int:
        """Send to every subscription, or one client's. Returns how many got it. None
        getting it fails: `OperationFailed` with the service's reason, else `NotFound`."""
        key = self._started_key()
        await self._forget_unpaired()
        subscriptions = await self._subscriptions.subscriptions(client)
        payload = {"title": title or "Shelter", "body": message, "url": "/"}
        body = json.dumps(payload, ensure_ascii=False).encode()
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
        try:
            async with asyncio.timeout(self.send_seconds):
                reply = await self.http.post(sub.endpoint, content=data, headers=headers)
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

    async def _forget_unpaired(self) -> None:
        for client in await self._subscriptions.forget_unpaired():
            self.log.info("forgot the push subscriptions of unpaired client %s", client)

    def _started_key(self) -> ec.EllipticCurvePrivateKey:
        if self._key is None:
            raise ConnectionUnavailable("notify has not started")
        return self._key
