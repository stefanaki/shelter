"""The `clients` table: paired clients, their tokens stored as hashes."""

from dataclasses import dataclass

from sqlalchemy import select, update

from shelter.db.database import Database
from shelter.db.tables import ClientRow


@dataclass(frozen=True, slots=True)
class StoredClient:
    id: str
    name: str
    role: str
    token_hash: str
    created_at: float
    last_seen_at: float | None


class ClientRows:
    def __init__(self, db: Database) -> None:
        self._db = db

    async def load(self) -> list[StoredClient]:
        """Clients that are not revoked, in the order they paired."""
        async with self._db.session() as session:
            rows = await session.scalars(
                select(ClientRow)
                .where(ClientRow.revoked_at.is_(None))
                .order_by(ClientRow.created_at, ClientRow.id)
            )
            return [_stored(row) for row in rows]

    async def add(self, client: StoredClient) -> None:
        async with self._db.session.begin() as session:
            session.add(
                ClientRow(
                    id=client.id,
                    name=client.name,
                    role=client.role,
                    token_hash=client.token_hash,
                    created_at=client.created_at,
                    last_seen_at=client.last_seen_at,
                    revoked_at=None,
                )
            )

    async def touch(self, client: str, at: float) -> None:
        async with self._db.session.begin() as session:
            await session.execute(
                update(ClientRow).where(ClientRow.id == client).values(last_seen_at=at)
            )

    async def revoke(self, client: str, at: float) -> bool:
        """Mark the client revoked. False when it is unknown or already revoked."""
        async with self._db.session.begin() as session:
            row = await session.get(ClientRow, client)
            if row is None or row.revoked_at is not None:
                return False
            row.revoked_at = at
            return True


def _stored(row: ClientRow) -> StoredClient:
    return StoredClient(
        row.id, row.name, row.role, row.token_hash, row.created_at, row.last_seen_at
    )
