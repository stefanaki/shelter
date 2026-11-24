"""A stored connection: the id and the settings it may hold, and how it is listed."""

import re
from collections.abc import Collection, Mapping
from dataclasses import dataclass, field

from pydantic import JsonValue, ValidationError
from shelter_core import InvalidArguments, Plugin

from shelter.db import StoredConnection
from shelter.operations import KERNEL_NAMESPACES
from shelter.supervisor.health import RunStatus
from shelter.supervisor.supervised import Supervised
from shelter.validation import explain, issues

_ID = re.compile(r"^[a-z][a-z0-9_]*$")
# The `connections.id` column; entity ids add a local id to it.
_ID_LENGTH = 64


@dataclass(frozen=True, slots=True)
class ConnectionInfo:
    id: str
    plugin: str
    enabled: bool
    status: RunStatus
    # Why it is in `error`.
    problem: str | None = None
    # As stored, secrets in clear; for the owner's view, which hides them.
    settings: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue], repr=False)
    # Local entity id -> the owner's guest visibility override.
    guests: Mapping[str, bool] = field(default_factory=dict[str, bool])


def listed(row: StoredConnection, installed: bool, supervised: Supervised | None) -> ConnectionInfo:
    status: RunStatus = "stopped"
    problem: str | None = None
    if not installed:
        status, problem = "error", f"plugin {row.plugin} is not installed"
    elif supervised is not None:
        status, problem = supervised.status, supervised.problem
    return ConnectionInfo(
        row.id, row.plugin, row.enabled, status, problem, row.settings, row.guests
    )


def new_row(
    plugin: Plugin,
    settings: Mapping[str, JsonValue],
    taken: Collection[str],
    *,
    connection: str | None,
    enabled: bool,
) -> StoredConnection:
    """A row with valid settings, under `connection` or a suggested id."""
    connection = connection or suggest_id(plugin.id, taken)
    check_id(connection, taken)
    stored = validated(plugin, connection, settings)
    return StoredConnection(connection, plugin.id, enabled, stored, {})


def check_id(connection: str, taken: Collection[str]) -> None:
    if not _ID.match(connection) or len(connection) > _ID_LENGTH:
        raise InvalidArguments(
            f"{connection!r}: use up to {_ID_LENGTH} lowercase letters, digits and _, "
            "starting with a letter"
        )
    if connection in taken:
        raise InvalidArguments(f"connection id {connection!r} is taken")
    # A kernel operation's target is its namespace.
    if connection in KERNEL_NAMESPACES:
        raise InvalidArguments(f"{connection!r} is a name the hub uses; pick another")


def suggest_id(plugin: str, taken: Collection[str]) -> str:
    """The plugin's id, then `<plugin>_2`, `<plugin>_3`, …"""
    unavailable = set(taken) | KERNEL_NAMESPACES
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
