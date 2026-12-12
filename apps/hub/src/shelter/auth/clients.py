import hashlib
import logging
import secrets
import uuid
from collections.abc import Callable
from dataclasses import dataclass, replace

from shelter_core import Caller, PairedClient, Role

from shelter.db import ClientRows, StoredClient

log = logging.getLogger(__name__)

_TOKEN_BYTES = 32
# Seconds between `last_seen_at` writes for one client: every request authenticates.
_TOUCH_EVERY = 60.0
_NAME_LENGTH = 100


@dataclass(frozen=True, slots=True)
class Client:
    id: str
    name: str
    role: Role
    created_at: float
    last_seen_at: float | None

    def caller(self) -> Caller:
        return Caller(self.role, self.name, self.id)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class PairedClients:
    """Kept in memory, by token hash: a home has a handful of clients. The table is the truth."""

    def __init__(self, rows: ClientRows, clock: Callable[[], float]) -> None:
        self._rows = rows
        self._clock = clock
        self._by_hash: dict[str, Client] = {}
        self._touched: dict[str, float] = {}
        self._revoked: list[Callable[[str], None]] = []

    def watch_revoked(self, watcher: Callable[[str], None]) -> Callable[[], None]:
        self._revoked.append(watcher)

        def remove() -> None:
            if watcher in self._revoked:
                self._revoked.remove(watcher)

        return remove

    async def load(self) -> None:
        self._by_hash = {row.token_hash: _client(row) for row in await self._rows.load()}

    async def create(self, name: str, role: Role) -> tuple[Client, str]:
        """A new client and its token. The token is not kept: this is its only copy."""
        token = secrets.token_urlsafe(_TOKEN_BYTES)
        row = StoredClient(
            id=uuid.uuid4().hex,
            name=name.strip()[:_NAME_LENGTH] or "Unnamed",
            role=role,
            token_hash=hash_token(token),
            created_at=self._clock(),
            last_seen_at=None,
        )
        await self._rows.add(row)
        client = self._by_hash[row.token_hash] = _client(row)
        log.info("paired %r as %s: client %s", client.name, role, client.id)
        return client, token

    async def authenticate(self, token: str | None) -> Client | None:
        if not token:
            return None
        token_hash = hash_token(token)
        client = self._by_hash.get(token_hash)
        if client is None:
            return None
        now = self._clock()
        if now - self._touched.get(client.id, -_TOUCH_EVERY) >= _TOUCH_EVERY:
            self._touched[client.id] = now
            await self._rows.touch(client.id, now)
            # Unpaired while the touch was written.
            if token_hash not in self._by_hash:
                return None
            client = replace(client, last_seen_at=now)
            self._by_hash[token_hash] = client
        return client

    def is_paired(self, client: str) -> bool:
        return any(c.id == client for c in self._by_hash.values())

    def paired(self) -> list[PairedClient]:
        return [PairedClient(c.id, c.name, c.role) for c in self.list()]

    def list(self) -> list[Client]:
        return sorted(self._by_hash.values(), key=lambda c: c.created_at)

    def owners_exist(self) -> bool:
        return any(c.role == "owner" for c in self._by_hash.values())

    async def revoke(self, client: str) -> bool:
        """Unpair a client: its token stops working at once. False when it is not paired."""
        revoked = await self._rows.revoke(client, self._clock())
        self._by_hash = {h: c for h, c in self._by_hash.items() if c.id != client}
        self._touched.pop(client, None)
        if revoked:
            log.info("client %s unpaired", client)
            for watcher in list(self._revoked):
                try:
                    watcher(client)
                except Exception:
                    log.exception("revocation watcher failed")
        return revoked


def _client(row: StoredClient) -> Client:
    role: Role = "owner" if row.role == "owner" else "guest"
    return Client(row.id, row.name, role, row.created_at, row.last_seen_at)
