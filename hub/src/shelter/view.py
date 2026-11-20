"""What each role sees of the home: connections, entities and their states (§5.3, D10)."""

import asyncio
from collections.abc import Sequence

from shelter_core import Entity, NotFound, Plugin

from shelter.caller import Role
from shelter.connections import ConnectionInfo, Connections
from shelter.health import with_ui_problem
from shelter.state import State
from shelter.supervisor import Supervisor
from shelter.uis import PluginUis
from shelter.wire import (
    ConnectionMsg,
    ConnectionOut,
    EntityOut,
    Health,
    PageOut,
    StateOut,
    SyncMsg,
)

ROLES: tuple[Role, ...] = ("owner", "guest")


class View:
    """Entities come from each connection's last published run. Which entity ids a role
    may see is kept per role and recomputed on topology changes only (`refresh`)."""

    def __init__(
        self,
        *,
        plugins: Sequence[Plugin],
        connections: Connections,
        supervisor: Supervisor,
        state: State,
        uis: PluginUis,
    ) -> None:
        self._names = {p.id: p.name for p in plugins}
        self._connections = connections
        self._supervisor = supervisor
        self._state = state
        self._uis = uis
        self._visible: dict[Role, frozenset[str]] = {role: frozenset() for role in ROLES}

    def visible(self, role: Role, entity_id: str) -> bool:
        return entity_id in self._visible[role]

    def refresh(self) -> None:
        shown = [e for c in self._supervisor.connections() for e in self._supervisor.entities(c)]
        self._visible = {role: frozenset(e.id for e in shown if _sees(role, e)) for role in ROLES}

    async def sync(self, role: Role) -> SyncMsg:
        infos = await self._connections.list()
        entities = {info.id: self._entities(role, info.id) for info in infos}
        pages = {info.id: self._pages(role, info.id, entities[info.id]) for info in infos}
        infos = [i for i in infos if _shown(role, entities[i.id], pages[i.id])]
        async with asyncio.TaskGroup() as tasks:
            health = [tasks.create_task(self._health(info)) for info in infos]
        return SyncMsg(
            connections=[
                self._out(role, info, h.result()) for info, h in zip(infos, health, strict=True)
            ],
            entities=[e for info in infos for e in entities[info.id]],
            pages=[p for info in infos for p in pages[info.id]],
        )

    async def slice(self, connection: str) -> dict[Role, ConnectionMsg]:
        """The `connection` message for each role. Its `connection` is None when the
        connection is gone, or the role no longer sees it."""
        try:
            info = await self._connections.get(connection)
        except NotFound:
            gone = ConnectionMsg(id=connection, connection=None, entities=[], pages=[])
            return dict.fromkeys(ROLES, gone)
        health = await self._health(info)
        slices: dict[Role, ConnectionMsg] = {}
        for role in ROLES:
            entities = self._entities(role, connection)
            pages = self._pages(role, connection, entities)
            shown = _shown(role, entities, pages)
            slices[role] = ConnectionMsg(
                id=connection,
                connection=self._out(role, info, health) if shown else None,
                entities=entities,
                pages=pages,
            )
        return slices

    async def connection(self, info: ConnectionInfo) -> ConnectionOut:
        """A connection as an owner sees it."""
        return self._out("owner", info, await self._health(info))

    def _entities(self, role: Role, connection: str) -> list[EntityOut]:
        return [self._entity(e) for e in self._supervisor.entities(connection) if _sees(role, e)]

    def _pages(self, role: Role, connection: str, entities: list[EntityOut]) -> list[PageOut]:
        """Its pages for `role`, each with the entities it lists that `role` sees."""
        seen = {e.id for e in entities}
        return [
            PageOut(
                id=page.id,
                connection=page.connection,
                title=page.title,
                icon=page.icon,
                entities=[e for e in page.entities if e in seen],
                queries=list(page.queries),
            )
            for page in self._supervisor.pages(connection)
            if role == "owner" or page.guests
        ]

    def _entity(self, entity: Entity) -> EntityOut:
        current = self._state.get(entity.id)
        state = None
        if current is not None:
            value = None if current.value is None else current.value.model_dump(mode="json")
            state = StateOut(value=value, status=current.status, at=current.at)
        return EntityOut(
            id=entity.id,
            connection=entity.connection,
            plugin=entity.plugin,
            type=entity.type_id,
            name=entity.name,
            capabilities=sorted(entity.capabilities),
            options={key: list(values) for key, values in entity.options.items()},
            guests=entity.guests,
            state=state,
        )

    async def _health(self, info: ConnectionInfo) -> Health:
        try:
            health = await self._supervisor.health(info.id)
        except NotFound:
            # Not supervised: disabled, or its plugin is missing.
            health = Health(level="error", problem=info.problem or info.status)
        return with_ui_problem(health, self._uis.problem(info.plugin))

    def _out(self, role: Role, info: ConnectionInfo, health: Health) -> ConnectionOut:
        name = self._names.get(info.plugin, info.plugin)
        return ConnectionOut(
            id=info.id,
            plugin=info.plugin,
            # Two connections of one plugin (two Tapo accounts) are told apart by id.
            name=name if info.id == info.plugin else f"{name} ({info.id})",
            status=info.status,
            # A problem names hosts and accounts; guests get the level only.
            health=health if role == "owner" else Health(level=health.level),
            ui=self._uis.out(info.plugin),
        )


def _shown(role: Role, entities: list[EntityOut], pages: list[PageOut]) -> bool:
    """A guest sees a connection only through an entity or a page it may see."""
    return role == "owner" or bool(entities) or bool(pages)


def _sees(role: Role, entity: Entity) -> bool:
    return role == "owner" or entity.guests
