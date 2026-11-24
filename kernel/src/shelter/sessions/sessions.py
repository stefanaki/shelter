"""Client sessions: one per WebSocket, fed by state changes, events, connection slices and
calls (§5.4)."""

import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from shelter_core import (
    Change,
    EntityAdded,
    EntityRemoved,
    EventEmitted,
    Locale,
    Role,
    StateChanged,
)

from shelter.auth import Client, PairedClients
from shelter.registry import Registry
from shelter.sessions.session import UNAUTHORIZED, Session, Socket, Synced
from shelter.sessions.view import ROLES, View
from shelter.supervisor import Supervisor
from shelter.wire import EntityOut, EventMessage, HelloMessage, client_out

log = logging.getLogger(__name__)


class Sessions:
    """Every open session. A state or an event reaches the sessions whose role sees its
    entity; a connection that changes becomes one `connection` slice per role."""

    def __init__(
        self,
        *,
        view: View,
        supervisor: Supervisor,
        registry: Registry,
        clients: PairedClients,
        version: str,
        locale: Locale,
    ) -> None:
        self._view = view
        self._supervisor = supervisor
        self._registry = registry
        self._clients = clients
        self._version = version
        self._locale: Locale = locale
        self._sessions: set[Session] = set()
        self._dirty: set[str] = set()
        self._wake = asyncio.Event()

    @asynccontextmanager
    async def running(self) -> AsyncGenerator[None]:
        """Follow the registry, the connections and revocations, and send the slices of
        changed connections, until the block exits."""
        removers = [
            self._registry.watch(self._entity_changed),
            self._supervisor.watch(self._connection_changed),
            self._clients.watch_revoked(self._revoked),
        ]
        try:
            async with asyncio.TaskGroup() as tasks:
                sending = tasks.create_task(self._send_slices(), name="connection slices")
                try:
                    yield
                finally:
                    sending.cancel()
        finally:
            for remove in removers:
                remove()

    async def serve(self, socket: Socket, client: Client) -> None:
        """Run an accepted socket's session until either side closes it."""
        session = Session(socket, client, self._supervisor.operations)
        hello = HelloMessage(client=client_out(client), version=self._version, locale=self._locale)
        # A revoke while the client authenticated found no session to close.
        if not self._clients.is_paired(client.id):
            await session.close_now(UNAUTHORIZED)
            return
        # Before the sync is built, so no change after it is missed.
        self._sessions.add(session)
        try:
            await session.run(hello, lambda: self._sync(client.role))
        finally:
            self._sessions.discard(session)

    async def _sync(self, role: Role) -> Synced:
        sync = await self._view.sync(role)
        return Synced(sync, self._states(sync.entities))

    def _states(self, entities: list[EntityOut]) -> list[tuple[str, str]]:
        """Each entity's id and `state` message, of those that have a state."""
        found = ((entity.id, self._registry.state(entity.id)) for entity in entities)
        return [(entity_id, state.encoded) for entity_id, state in found if state is not None]

    def _entity_changed(self, change: Change) -> None:
        match change:
            case StateChanged(entity=entity_id):
                state = self._registry.state(entity_id)
                if state is not None:
                    for session in self._seeing(entity_id):
                        session.outbox.put_latest(("state", entity_id), state.encoded)
            case EventEmitted(entity=entity_id, event=event):
                message = EventMessage(
                    entity=entity_id, event=event.type_id, data=event.model_dump(mode="json")
                )
                text = message.model_dump_json()
                for session in self._seeing(entity_id):
                    session.outbox.put(text)
            case EntityAdded(entity=entity_id) | EntityRemoved(entity=entity_id):
                self._connection_changed(entity_id.rpartition(".")[0])

    def _seeing(self, entity_id: str) -> list[Session]:
        sees = {role: self._view.sees(role, entity_id) for role in ROLES}
        return [session for session in self._sessions if sees[session.role]]

    def _connection_changed(self, connection: str) -> None:
        self._dirty.add(connection)
        self._wake.set()

    def _revoked(self, client: str) -> None:
        for session in list(self._sessions):
            if session.client.id == client:
                session.close(UNAUTHORIZED)

    async def _send_slices(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            dirty, self._dirty = self._dirty, set()
            if not self._sessions:
                continue
            # In parallel: each slice waits for its connection's health check.
            async with asyncio.TaskGroup() as tasks:
                for connection in sorted(dirty):
                    tasks.create_task(self._send_slice(connection))

    async def _send_slice(self, connection: str) -> None:
        try:
            slices = await self._view.slices(connection)
        except Exception:
            log.exception("cannot build the slice of %s", connection)
            return
        texts = {role: slices[role].model_dump_json() for role in ROLES}
        states = {role: self._states(slices[role].entities) for role in ROLES}
        for session in list(self._sessions):
            role = session.role
            session.connection(slices[role], texts[role], states[role])
