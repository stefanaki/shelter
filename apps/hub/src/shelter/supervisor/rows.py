import re
from collections.abc import Collection, Mapping
from dataclasses import dataclass, field

from pydantic import JsonValue, ValidationError
from shelter_core import InvalidArguments, Plugin

from shelter.db import StoredConnection
from shelter.forms.labels import label_of
from shelter.operations import HUB_NAMESPACES
from shelter.supervisor.supervised import Supervised
from shelter.validation import explain, issues
from shelter.wire import RunStatus

_ID = re.compile(r"^[a-z][a-z0-9_]*$")
# The `connections.id` column; entity ids add a local id to it.
_ID_LENGTH = 64


@dataclass(frozen=True, slots=True)
class ConnectionInfo:
    id: str
    plugin: str
    # Its plugin's name, or its id while it is not installed.
    plugin_name: str
    # The name its owner gave it, if any; without, it is named after its plugin and its id.
    own_name: str | None
    default_name: str
    enabled: bool
    status: RunStatus
    # Why it is in `error`.
    problem: str | None = None
    # As stored, secrets in clear; for the owner's view, which hides them.
    settings: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue], repr=False)
    # Local entity id -> the owner's guest visibility override.
    guests: Mapping[str, bool] = field(default_factory=dict[str, bool])

    @property
    def name(self) -> str:
        """As a person reads it."""
        return self.own_name or self.default_name


def listed(
    row: StoredConnection, plugin: Plugin | None, supervised: Supervised | None
) -> ConnectionInfo:
    """`plugin`: the installed plugin of the row, if it is."""
    status: RunStatus = "stopped"
    problem: str | None = None
    if plugin is None:
        status, problem = "error", "Its plugin is not installed"
    elif supervised is not None:
        status, problem = supervised.status, supervised.problem
    plugin_name = row.plugin if plugin is None else plugin.name
    return ConnectionInfo(
        row.id,
        row.plugin,
        plugin_name,
        row.name,
        default_name(row.id, row.plugin, plugin_name),
        row.enabled,
        status,
        problem,
        row.settings,
        row.guests,
    )


def default_name(connection: str, plugin: str, plugin_name: str) -> str:
    """A connection without a name its owner gave, as a person reads it, never by its id:
    its plugin's name and, when the owner named its id apart, the rest of it ("TP-Link Tapo
    · Desk" for `tapo_desk`)."""
    rest = connection.removeprefix(f"{plugin}_")
    if rest in ("", plugin):
        return plugin_name
    return f"{plugin_name} · {label_of(rest)}"


def own_name(name: str | None) -> str | None:
    """A name as the owner typed it, as stored: blank is none."""
    return (name or "").strip() or None


def new_row(
    plugin: Plugin,
    settings: Mapping[str, JsonValue],
    taken: Collection[str],
    *,
    connection: str | None,
    enabled: bool,
    name: str | None = None,
) -> StoredConnection:
    """A row with valid settings, under `connection` or a suggested id."""
    connection = connection or suggest_id(plugin.id, taken)
    check_id(connection, taken)
    stored = validated(plugin, connection, settings)
    return StoredConnection(connection, plugin.id, enabled, stored, {}, own_name(name))


def check_id(connection: str, taken: Collection[str]) -> None:
    if not _ID.match(connection) or len(connection) > _ID_LENGTH:
        raise InvalidArguments(
            f"{connection!r}: use up to {_ID_LENGTH} lowercase letters, digits and _, "
            "starting with a letter"
        )
    if connection in taken:
        raise InvalidArguments(f"connection id {connection!r} is taken")
    # A hub operation's target is its namespace.
    if connection in HUB_NAMESPACES:
        raise InvalidArguments(f"{connection!r} is a name the hub uses; pick another")


def suggest_id(plugin: str, taken: Collection[str]) -> str:
    """The plugin's id, then `<plugin>_2`, `<plugin>_3`, …"""
    unavailable = set(taken) | HUB_NAMESPACES
    if plugin not in unavailable:
        return plugin
    n = 2
    while f"{plugin}_{n}" in unavailable:
        n += 1
    return f"{plugin}_{n}"


def validated(
    plugin: Plugin, connection: str, settings: Mapping[str, JsonValue]
) -> dict[str, JsonValue]:
    """The settings as stored, or `InvalidArguments` saying what is wrong."""
    try:
        return plugin.settings.model_validate(dict(settings)).stored()
    except Exception as err:
        problem = explain(err, "settings")
        found = issues(err) if isinstance(err, ValidationError) else ()
        raise InvalidArguments(f"{connection}: invalid settings: {problem}", found) from None


def keep_secrets(
    plugin: Plugin, stored: Mapping[str, JsonValue], given: Mapping[str, JsonValue]
) -> dict[str, JsonValue]:
    """`given` with the stored secrets it leaves out: a client never gets secrets back, so a
    form leaves them out to keep them."""
    fields = plugin.settings.model_fields
    keys = {fields[name].alias or name for name in plugin.settings.secret_fields()}
    return {**{k: stored[k] for k in keys - given.keys() if k in stored}, **given}
