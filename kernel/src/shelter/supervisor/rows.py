"""What a stored connection may hold: its id and its settings."""

import re
from collections.abc import Collection, Mapping

from pydantic import JsonValue, ValidationError
from shelter_core import InvalidArguments, Plugin

from shelter.operations import KERNEL_NAMESPACES
from shelter.validation import explain, issues

_ID = re.compile(r"^[a-z][a-z0-9_]*$")
# The `connections.id` column; entity ids add a local id to it.
_ID_LENGTH = 64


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
