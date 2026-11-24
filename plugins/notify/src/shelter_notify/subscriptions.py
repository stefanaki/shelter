"""Where push subscriptions are kept: the collection `subscriptions`, by the SHA-256 of their
endpoint, grouped by their client."""

import hashlib
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from pydantic import BaseModel
from shelter_core import Store


class Subscription(BaseModel):
    id: str
    client: str
    endpoint: str
    p256dh: str
    auth: str


@dataclass(frozen=True, slots=True)
class Gone:
    """The push service no longer knows the subscription (404, 410)."""


@dataclass(frozen=True, slots=True)
class Refused:
    why: str


type Outcome = Gone | Refused | None  # None: delivered


def subscription_id(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()


class SubscriptionStore:
    def __init__(self, store: Store) -> None:
        self._subscriptions = store.collection("subscriptions", Subscription)

    async def put(self, client: str, endpoint: str, p256dh: str, auth: str) -> None:
        """Keep a subscription for `client`. One the hub already has, by endpoint, moves to
        `client` with its new keys and keeps its place."""
        sub_id = subscription_id(endpoint)
        subscription = Subscription(
            id=sub_id, client=client, endpoint=endpoint, p256dh=p256dh, auth=auth
        )
        await self._subscriptions.put(sub_id, subscription, group=client)

    async def remove(self, client: str, endpoint: str) -> None:
        await self._subscriptions.delete(subscription_id(endpoint), group=client)

    async def forget_client(self, client: str) -> None:
        await self._subscriptions.delete(group=client)

    async def forget_unpaired(self, paired: Collection[str]) -> list[str]:
        """Forget the subscriptions of the clients not in `paired`. Returns those clients."""
        unpaired = sorted({s.client for s in await self._subscriptions.list()} - set(paired))
        for client in unpaired:
            await self.forget_client(client)
        return unpaired

    async def subscriptions(self, client: str | None = None) -> list[Subscription]:
        """Every subscription, or one client's, oldest first."""
        return list(await self._subscriptions.list(group=client))

    async def forget_gone(self, outcomes: Mapping[str, Outcome]) -> None:
        """Forget the subscriptions the push service no longer knows."""
        for sub_id, outcome in outcomes.items():
            if isinstance(outcome, Gone):
                await self._subscriptions.delete(sub_id)
