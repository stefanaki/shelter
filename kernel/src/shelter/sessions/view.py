"""What each role sees of the home: connections, their entities and their pages (§5.4)."""

import asyncio
from collections.abc import Sequence
from typing import Protocol

from shelter_core import EntityInfo, NotFound, Plugin, Role

from shelter.registry import Registry
from shelter.supervisor import ConnectionInfo, Supervisor
from shelter.wire import (
    ConnectionMessage,
    ConnectionOut,
    EntityOut,
    Health,
    SyncMessage,
    UiOut,
)

ROLES: tuple[Role, ...] = ("owner", "guest")


class Uis(Protocol):
    def served(self, plugin: str, role: Role) -> UiOut | None:
        """The plugin's built UI with the pages `role` may see; None when it has none."""
        ...


class View:
    """Entities come from the registry, connections from the supervisor. A guest sees the
    entities for guests, after the owner's overrides, and the pages for guests."""

    def __init__(
        self,
        *,
        plugins: Sequence[Plugin],
        supervisor: Supervisor,
        registry: Registry,
        uis: Uis,
    ) -> None:
        self._names = {plugin.id: plugin.name for plugin in plugins}
        self._supervisor = supervisor
        self._registry = registry
        self._uis = uis

    def sees(self, role: Role, entity_id: str) -> bool:
        info = self._registry.info(entity_id)
        return info is not None and _sees(role, info)

    async def sync(self, role: Role) -> SyncMessage:
        infos = await self._supervisor.list()
        async with asyncio.TaskGroup() as tasks:
            # In parallel: each health check may wait for its plugin.
            healths = [tasks.create_task(self._health(info)) for info in infos]
        connections: list[ConnectionOut] = []
        entities: list[EntityOut] = []
        for info, health in zip(infos, healths, strict=True):
            out = self._out(role, info, health.result())
            shown = self._entities(role, info.id)
            if _shown(role, out, shown):
                connections.append(out)
                entities += shown
        return SyncMessage(connections=connections, entities=entities)

    async def slices(self, connection: str) -> dict[Role, ConnectionMessage]:
        """The `connection` message for each role. Its `connection` is None when the
        connection is gone, or the role does not see it."""
        try:
            info = await self._supervisor.get(connection)
        except NotFound:
            gone = ConnectionMessage(id=connection, connection=None, entities=[])
            return dict.fromkeys(ROLES, gone)
        health = await self._health(info)
        slices: dict[Role, ConnectionMessage] = {}
        for role in ROLES:
            out = self._out(role, info, health)
            entities = self._entities(role, connection)
            shown = _shown(role, out, entities)
            slices[role] = ConnectionMessage(
                id=connection, connection=out if shown else None, entities=entities
            )
        return slices

    async def connection(self, info: ConnectionInfo) -> ConnectionOut:
        """A connection as an owner sees it. `NotFound` once it is gone."""
        found = await self._supervisor.health(info.id)
        return self._out("owner", info, Health(level=found.level, problem=found.problem))

    def _entities(self, role: Role, connection: str) -> list[EntityOut]:
        return [
            EntityOut(
                id=info.id,
                connection=info.connection,
                name=info.name,
                types=list(info.types),
                guests=info.guests,
            )
            for info in self._registry.entities()
            if info.connection == connection and _sees(role, info)
        ]

    async def _health(self, info: ConnectionInfo) -> Health:
        try:
            found = await self._supervisor.health(info.id)
        except NotFound:
            # Removed since it was listed; its `connection` message follows.
            return Health(level="error", problem=info.problem or info.status)
        return Health(level=found.level, problem=found.problem)

    def _out(self, role: Role, info: ConnectionInfo, health: Health) -> ConnectionOut:
        return ConnectionOut(
            id=info.id,
            plugin=info.plugin,
            name=self._names.get(info.plugin, info.plugin),
            status=info.status,
            # A problem names hosts and accounts; guests get the level only.
            health=health if role == "owner" else Health(level=health.level),
            ui=self._uis.served(info.plugin, role),
        )


def _shown(role: Role, connection: ConnectionOut, entities: list[EntityOut]) -> bool:
    """A guest sees a connection only through an entity or a page it may see. A page shows
    only while its connection runs (§8)."""
    pages = [] if connection.ui is None or connection.status != "running" else connection.ui.pages
    return role == "owner" or bool(entities) or bool(pages)


def _sees(role: Role, entity: EntityInfo) -> bool:
    return role == "owner" or entity.guests
