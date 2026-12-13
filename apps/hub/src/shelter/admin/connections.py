import asyncio
from collections.abc import Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import InvalidArguments, NotFound, Plugin, action, query
from shelter_core.forms import SuggestRequest

from shelter.admin.models import (
    ConnectionAdminOut,
    PluginOut,
    SettingsOut,
    SetupOut,
    SuggestionOut,
)
from shelter.admin.suggest import source_at, suggestions
from shelter.forms import form_of
from shelter.sessions import View
from shelter.supervisor import ConnectionInfo, Supervisor
from shelter.supervisor.rows import keep_secrets

# Changing a connection waits for it to stop.
_CHANGE_TIMEOUT = 30.0

# The `connections.name` column.
type ConnectionName = Annotated[str, Field(max_length=100)]


def public_settings(plugin: Plugin | None, stored: Mapping[str, JsonValue]) -> SettingsOut:
    """The settings without secrets. Stored settings that no longer validate show as
    stored, so the owner can see what to fix."""
    if plugin is None:
        # Which fields are secret is unknown: show nothing.
        return SettingsOut(values={}, secrets_set=[])
    try:
        public = plugin.settings.model_validate(dict(stored)).public()
    except Exception:
        fields = plugin.settings.model_fields
        secrets = {fields[name].alias or name for name in plugin.settings.secret_fields()}
        return SettingsOut(
            values={k: v for k, v in stored.items() if k not in secrets},
            secrets_set=sorted(k for k in secrets if stored.get(k) is not None),
        )
    return SettingsOut(values=public.values, secrets_set=sorted(public.secrets_set))


def setup_actions(plugin: Plugin | None) -> list[SetupOut]:
    if plugin is None:
        return []
    return [
        SetupOut(op=spec.id, description=spec.meta.description)
        for spec in plugin.operations.values()
        if spec.meta.setup
    ]


class ConnectionOps:
    def __init__(self, supervisor: Supervisor, view: View) -> None:
        self._plugins = {p.id: p for p in supervisor.installed()}
        self._forms = {p.id: form_of(p.settings) for p in self._plugins.values()}
        self._supervisor = supervisor
        self._view = view

    @query("Installed plugins, with the settings form to add a connection of each.")
    async def plugins(self) -> list[PluginOut]:
        return [
            PluginOut(id=p.id, name=p.name, form=self._forms[p.id]) for p in self._plugins.values()
        ]

    @query(
        "Values a plugin suggests for the settings field at `path` (names and list indexes), "
        "from the settings a form holds now; the stored secrets of connection `id` fill in."
    )
    async def suggest(
        self,
        plugin: str,
        path: list[str | int],
        settings: dict[str, JsonValue],
        id: str | None = None,
    ) -> list[SuggestionOut]:
        installed = self._plugins.get(plugin)
        if installed is None:
            raise InvalidArguments(f"plugin {plugin!r} is not installed")
        source = source_at(self._forms[plugin], path)
        if source is None:
            where = ".".join(map(str, path))
            raise InvalidArguments(f"{plugin}: the field {where!r} has no suggestions")
        draft: dict[str, JsonValue] = settings
        if id is not None:
            info = await self._supervisor.get(id)
            if info.plugin != plugin:
                raise InvalidArguments(f"{id} is not a connection of {plugin}")
            draft = keep_secrets(installed, info.settings, settings)
        return await suggestions(installed, source, SuggestRequest(tuple(path), draft))

    @action(
        "Add a connection of a plugin and start it. `name`: what people read it as; by "
        "default its plugin's name and the rest of its id.",
        agent=False,
        timeout=_CHANGE_TIMEOUT,
    )
    async def add(
        self,
        plugin: str,
        settings: dict[str, JsonValue],
        id: str | None = None,
        enabled: bool = True,
        name: ConnectionName | None = None,
    ) -> ConnectionAdminOut:
        added = await self._supervisor.add(
            plugin, settings, connection=id, enabled=enabled, name=name
        )
        return await self._admin(await self._supervisor.get(added))

    @action(
        "Name a connection as people read it; null or blank names it after its plugin and "
        "its id again. It keeps running.",
        agent=False,
    )
    async def rename(self, id: str, name: ConnectionName | None) -> ConnectionAdminOut:
        await self._supervisor.rename(id, name)
        return await self._admin(await self._supervisor.get(id))

    @action(
        "Replace a connection's settings and restart it. A secret left out keeps its value.",
        agent=False,
        timeout=_CHANGE_TIMEOUT,
    )
    async def change(self, id: str, settings: dict[str, JsonValue]) -> ConnectionAdminOut:
        await self._supervisor.change(id, settings)
        return await self._admin(await self._supervisor.get(id))

    @action("Start or stop a connection.", agent=False, timeout=_CHANGE_TIMEOUT)
    async def set_enabled(self, id: str, enabled: bool) -> ConnectionAdminOut:
        await self._supervisor.set_enabled(id, enabled)
        return await self._admin(await self._supervisor.get(id))

    @action(
        "Delete a connection with its storage and last states.",
        agent=False,
        timeout=_CHANGE_TIMEOUT,
    )
    async def remove(self, id: str) -> None:
        await self._supervisor.remove(id)

    @action("Show an entity to guests or hide it; null restores the plugin's choice.", agent=False)
    async def set_guests(self, entity: str, guests: bool | None) -> None:
        await self._supervisor.set_guests(entity, guests)

    # Last in the class: it shadows the builtin `list` in the annotations below it.
    @query("Every connection, in the order they were added, with its setup actions.")
    async def list(self) -> list[ConnectionAdminOut]:
        # Together: each waits for its plugin's health check.
        async with asyncio.TaskGroup() as tasks:
            found = [tasks.create_task(self._listed(i)) for i in await self._supervisor.list()]
        return [out for task in found if (out := task.result()) is not None]

    async def _listed(self, info: ConnectionInfo) -> ConnectionAdminOut | None:
        """None for a connection removed while the list was made."""
        try:
            return await self._admin(info)
        except NotFound:
            return None

    async def _admin(self, info: ConnectionInfo) -> ConnectionAdminOut:
        plugin = self._plugins.get(info.plugin)
        out = await self._view.connection(info)
        return ConnectionAdminOut(
            **out.model_dump(),
            own_name=info.own_name,
            default_name=info.default_name,
            enabled=info.enabled,
            settings=public_settings(plugin, info.settings),
            guests=dict(info.guests),
            setup=setup_actions(plugin),
        )
