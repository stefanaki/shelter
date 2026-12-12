import asyncio
import logging
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import shelter_core
from shelter.auth import PairedClients
from shelter.db import ClientRows, Database
from shelter_core import Caller, PairedClient


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
async def db(tmp_path: Path) -> AsyncIterator[Database]:
    db = await Database.open(tmp_path / "shelter.db")
    yield db
    await db.close()


async def loaded(db: Database, clock: Clock) -> PairedClients:
    clients = PairedClients(ClientRows(db), clock)
    await clients.load()
    return clients


async def test_a_token_authenticates_its_client_after_a_restart(db: Database) -> None:
    clock = Clock()
    client, token = await (await loaded(db, clock)).create("Phone", "owner")

    again = await loaded(db, clock)

    found = await again.authenticate(token)
    assert found is not None
    assert found.id == client.id
    assert found.last_seen_at == clock.now
    assert client.caller() == Caller("owner", "Phone", client.id)
    assert again.owners_exist()


async def test_an_unknown_or_missing_token_authenticates_nobody(db: Database) -> None:
    clients = await loaded(db, Clock())
    await clients.create("Phone", "owner")

    assert await clients.authenticate("not-a-token") is None
    assert await clients.authenticate(None) is None


async def test_only_the_token_hash_is_stored(db: Database) -> None:
    clients = await loaded(db, Clock())
    _, token = await clients.create("Phone", "guest")

    (row,) = await ClientRows(db).load()

    assert token not in row.token_hash
    assert len(row.token_hash) == 64


async def test_authenticating_records_when_the_client_was_last_seen(db: Database) -> None:
    clock = Clock()
    clients = await loaded(db, clock)
    _, token = await clients.create("TV", "guest")

    clock.now = 2000.0
    await clients.authenticate(token)

    # Both the live in-memory view and a fresh load reflect the updated timestamp.
    (live,) = clients.list()
    assert live.last_seen_at == 2000.0
    (seen,) = (await loaded(db, clock)).list()
    assert seen.last_seen_at == 2000.0


async def test_last_seen_is_written_at_most_once_a_minute(db: Database) -> None:
    clock = Clock()
    clients = await loaded(db, clock)
    _, token = await clients.create("TV", "guest")
    await clients.authenticate(token)

    clock.now += 30
    await clients.authenticate(token)

    (seen,) = (await loaded(db, clock)).list()
    assert seen.last_seen_at == 1000.0


class SlowRows(ClientRows):
    """Rows whose `touch` waits, as a write to a busy database does."""

    def __init__(self, db: Database) -> None:
        super().__init__(db)
        self.touching = asyncio.Event()
        self.release = asyncio.Event()

    async def touch(self, client: str, at: float) -> None:
        self.touching.set()
        await self.release.wait()
        await super().touch(client, at)


async def test_a_client_revoked_while_it_authenticates_is_refused(db: Database) -> None:
    clock = Clock()
    rows = SlowRows(db)
    clients = PairedClients(rows, clock)
    await clients.load()
    client, token = await clients.create("Phone", "owner")

    authenticating = asyncio.ensure_future(clients.authenticate(token))
    await rows.touching.wait()
    assert await clients.revoke(client.id)
    rows.release.set()

    assert await authenticating is None


async def test_a_revoked_token_no_longer_authenticates(db: Database) -> None:
    clock = Clock()
    clients = await loaded(db, clock)
    client, token = await clients.create("Phone", "owner")
    kept, _ = await clients.create("TV", "guest")

    assert await clients.revoke(client.id)

    assert await clients.authenticate(token) is None
    assert not clients.owners_exist()
    assert [c.id for c in (await loaded(db, clock)).list()] == [kept.id]
    assert not await clients.revoke(client.id)


async def test_paired_lists_the_clients_in_the_order_they_paired(db: Database) -> None:
    clock = Clock()
    clients = await loaded(db, clock)
    phone, _ = await clients.create("Phone", "owner")
    clock.now += 1
    tv, _ = await clients.create("TV", "guest")

    assert clients.paired() == [
        PairedClient(phone.id, "Phone", "owner"),
        PairedClient(tv.id, "TV", "guest"),
    ]
    assert clients.is_paired(tv.id)
    await clients.revoke(tv.id)
    assert not clients.is_paired(tv.id)


async def test_a_revocation_watcher_gets_the_client_until_it_is_removed(db: Database) -> None:
    clients = await loaded(db, Clock())
    phone, _ = await clients.create("Phone", "owner")
    tv, _ = await clients.create("TV", "guest")
    door: shelter_core.Clients = clients
    revoked: list[str] = []
    remove = door.watch_revoked(revoked.append)

    await clients.revoke(phone.id)
    await clients.revoke(phone.id)
    remove()
    await clients.revoke(tv.id)

    assert revoked == [phone.id]


async def test_a_failing_revocation_watcher_does_not_stop_the_others(
    db: Database, caplog: pytest.LogCaptureFixture
) -> None:
    clients = await loaded(db, Clock())
    phone, token = await clients.create("Phone", "owner")
    revoked: list[str] = []

    def fail(client: str) -> None:
        raise RuntimeError("watcher broke")

    clients.watch_revoked(fail)
    clients.watch_revoked(revoked.append)

    with caplog.at_level(logging.ERROR):
        assert await clients.revoke(phone.id)

    assert revoked == [phone.id]
    assert await clients.authenticate(token) is None
    assert "revocation watcher failed" in caplog.text
