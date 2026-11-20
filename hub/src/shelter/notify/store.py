"""Where push subscriptions are kept: the hub's `push_subscriptions` table (§4.7)."""

import hashlib
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.dialects.sqlite import insert

from shelter.db import Database
from shelter.db.tables import ClientRow, PushSubscriptionRow


@dataclass(frozen=True, slots=True)
class Subscription:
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


class SubscriptionStore:
    def __init__(self, db: Database) -> None:
        self._db = db

    async def put(self, client: str, endpoint: str, p256dh: str, auth: str, now: float) -> None:
        """Keep a subscription for `client`. One the hub already has, by endpoint, moves to
        `client` with its new keys."""
        sub_id = hashlib.sha256(endpoint.encode()).hexdigest()
        keys = {"client_id": client, "p256dh": p256dh, "auth": auth}
        row = insert(PushSubscriptionRow).values(
            id=sub_id, endpoint=endpoint, created_at=now, **keys
        )
        async with self._db.session.begin() as session:
            await session.execute(row.on_conflict_do_update(index_elements=["id"], set_=keys))

    async def remove(self, client: str, endpoint: str) -> None:
        async with self._db.session.begin() as session:
            await session.execute(
                delete(PushSubscriptionRow).where(
                    PushSubscriptionRow.client_id == client,
                    PushSubscriptionRow.endpoint == endpoint,
                )
            )

    async def forget_unpaired(self) -> list[str]:
        """Forget the subscriptions of clients that are no longer paired. Returns those
        clients."""
        paired = select(ClientRow.id).where(ClientRow.revoked_at.is_(None))
        async with self._db.session.begin() as session:
            gone = await session.scalars(
                select(PushSubscriptionRow.client_id)
                .where(PushSubscriptionRow.client_id.not_in(paired))
                .distinct()
            )
            clients = list(gone)
            await session.execute(
                delete(PushSubscriptionRow).where(PushSubscriptionRow.client_id.in_(clients))
            )
            return clients

    async def subscriptions(self, client: str | None = None) -> list[Subscription]:
        """Every subscription, or one client's, oldest first."""
        query = select(PushSubscriptionRow).order_by(PushSubscriptionRow.created_at)
        if client is not None:
            query = query.where(PushSubscriptionRow.client_id == client)
        async with self._db.session() as session:
            return [
                Subscription(r.id, r.client_id, r.endpoint, r.p256dh, r.auth)
                for r in await session.scalars(query)
            ]

    async def forget_gone(self, outcomes: Mapping[str, Outcome]) -> None:
        """Forget the subscriptions the push service no longer knows."""
        gone = [sub_id for sub_id, outcome in outcomes.items() if isinstance(outcome, Gone)]
        if not gone:
            return
        async with self._db.session.begin() as session:
            await session.execute(
                delete(PushSubscriptionRow).where(PushSubscriptionRow.id.in_(gone))
            )
