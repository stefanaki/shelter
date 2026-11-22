"""The kernel's admin operations: owner-only, not agent tools (§5.4, D12).

They run through the one operation registry, as `connections.*`, `clients.*` and
`pairing.*`. Each `list` method comes last in its class: it shadows the builtin there.
"""

import asyncio
import logging
from collections.abc import Mapping, Sequence
from typing import cast

from pydantic import JsonValue
from shelter_core import NotFound, OAuth, Plugin, action, describe_error, query

from shelter.auth import Clients, Pairing
from shelter.caller import Role
from shelter.connections import ConnectionInfo, Connections
from shelter.forms import form_of
from shelter.oauth import Logins
from shelter.operations import Operations
from shelter.view import View
from shelter.wire import (
    ClientOut,
    ConnectionAdminOut,
    OAuthStartOut,
    PendingOut,
    PluginOut,
    SettingsOut,
    client_out,
    pending_out,
)

log = logging.getLogger(__name__)

# Changing a connection waits for it to stop.
_CHANGE_TIMEOUT = 30.0
# Finding suggestions (cameras plugged in now) must not hold up the form.
_SUGGESTIONS_TIMEOUT = 3.0


def add_admin_operations(
    operations: Operations,
    *,
    plugins: Sequence[Plugin],
    connections: Connections,
    view: View,
    logins: Logins,
    clients: Clients,
    pairing: Pairing,
) -> None:
    operations.add_kernel("connections", ConnectionOps(plugins, connections, view, logins))
    operations.add_kernel("clients", ClientOps(clients))
    operations.add_kernel("pairing", PairingOps(pairing))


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


async def _settings_form(plugin: Plugin) -> dict[str, JsonValue]:
    """The settings' JSON Schema, with the plugin's suggestions on their fields as
    `suggestions: [{value, label}]`. Suggestions that fail are left out."""
    schema = plugin.settings.model_json_schema()
    if plugin.suggestions is None:
        return schema
    try:
        async with asyncio.timeout(_SUGGESTIONS_TIMEOUT):
            found = await plugin.suggestions()
    except Exception as err:
        log.warning("%s: no suggestions for its settings: %s", plugin.id, describe_error(err))
        return schema
    properties = schema.get("properties")
    if not isinstance(properties, dict):
        return schema
    fields = cast(dict[str, JsonValue], properties)
    for name, pairs in found.items():
        field = fields.get(name)
        if isinstance(field, dict):
            field["suggestions"] = [{"value": v, "label": label} for v, label in pairs]
    return schema


class ConnectionOps:
    def __init__(
        self, plugins: Sequence[Plugin], connections: Connections, view: View, logins: Logins
    ) -> None:
        self._plugins = {p.id: p for p in plugins}
        self._forms = {p.id: form_of(p.settings) for p in plugins}
        self._connections = connections
        self._view = view
        self._logins = logins

    @query("Installed plugins, with the settings form to add a connection of each.")
    async def plugins(self) -> list[PluginOut]:
        plugins = list(self._plugins.values())
        schemas = await asyncio.gather(*(_settings_form(p) for p in plugins))
        return [
            PluginOut(
                id=p.id,
                name=p.name,
                single=p.single,
                settings=schema,
                form=self._forms[p.id],
                oauth=issubclass(p.connection, OAuth),
            )
            for p, schema in zip(plugins, schemas, strict=True)
        ]

    @query("A connection with its settings, health and guest overrides.")
    async def get(self, id: str) -> ConnectionAdminOut:
        return await self._admin(await self._connections.get(id))

    @action("Add a connection of a plugin and start it.", agent=False, timeout=_CHANGE_TIMEOUT)
    async def add(
        self,
        plugin: str,
        settings: dict[str, JsonValue],
        id: str | None = None,
        enabled: bool = True,
    ) -> ConnectionAdminOut:
        added = await self._connections.add(plugin, settings, connection=id, enabled=enabled)
        return await self.get(added)

    @action(
        "Replace a connection's settings and restart it. A secret left out keeps its value.",
        agent=False,
        timeout=_CHANGE_TIMEOUT,
    )
    async def change(self, id: str, settings: dict[str, JsonValue]) -> ConnectionAdminOut:
        await self._connections.change(id, settings)
        return await self.get(id)

    @action("Start or stop a connection.", agent=False, timeout=_CHANGE_TIMEOUT)
    async def set_enabled(self, id: str, enabled: bool) -> ConnectionAdminOut:
        await self._connections.set_enabled(id, enabled)
        return await self.get(id)

    @action(
        "Delete a connection with its storage and last states.",
        agent=False,
        timeout=_CHANGE_TIMEOUT,
    )
    async def remove(self, id: str) -> None:
        await self._connections.remove(id)

    @action(
        "Start logging a running connection in to its account: the provider's login URL.",
        agent=False,
    )
    async def oauth_start(self, id: str) -> OAuthStartOut:
        return OAuthStartOut(url=await self._logins.start(id))

    @action("Show an entity to guests or hide it; null restores the plugin's choice.", agent=False)
    async def set_guests(self, entity: str, guests: bool | None) -> None:
        await self._connections.set_guests(entity, guests)

    @query("Every connection, stored ones first, then those built into the hub.")
    async def list(self) -> list[ConnectionAdminOut]:
        # Together: each waits for its plugin's health check.
        async with asyncio.TaskGroup() as tasks:
            found = [tasks.create_task(self._admin(i)) for i in await self._connections.list()]
        return [task.result() for task in found]

    async def _admin(self, info: ConnectionInfo) -> ConnectionAdminOut:
        out = await self._view.connection(info)
        return ConnectionAdminOut(
            **out.model_dump(),
            enabled=info.enabled,
            single=info.single,
            settings=public_settings(self._plugins.get(info.plugin), info.settings),
            guests=dict(info.guests),
        )


class ClientOps:
    def __init__(self, clients: Clients) -> None:
        self._clients = clients

    @action("Unpair a client: its token stops working and its sockets close.", agent=False)
    async def revoke(self, id: str) -> None:
        if not await self._clients.revoke(id):
            raise NotFound(f"no client {id}")

    @query("Paired clients, in the order they paired.")
    async def list(self) -> list[ClientOut]:
        return [client_out(c) for c in self._clients.list()]


class PairingOps:
    def __init__(self, pairing: Pairing) -> None:
        self._pairing = pairing

    @query("Pairing requests waiting for an owner.")
    async def pending(self) -> list[PendingOut]:
        return [pending_out(r) for r in self._pairing.pending()]

    @action("Approve a pairing request by its code, with a role.", agent=False)
    async def approve(self, code: str, role: Role, name: str | None = None) -> PendingOut:
        return pending_out(self._pairing.approve(code, role, name))

    @action("Deny a pairing request by its code.", agent=False)
    async def deny(self, code: str) -> PendingOut:
        return pending_out(self._pairing.deny(code))
