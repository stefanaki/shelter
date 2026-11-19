"""Find installed plugins through the `shelter.plugins` entry-point group."""

import logging
from collections.abc import Iterable, Sequence
from importlib.metadata import entry_points
from typing import Protocol

from shelter_core import EntityType, Plugin

from shelter.operations import KERNEL_NAMESPACES

log = logging.getLogger(__name__)

GROUP = "shelter.plugins"


class EntryPoint(Protocol):
    @property
    def name(self) -> str: ...
    @property
    def value(self) -> str: ...

    def load(self) -> object: ...


def installed() -> list[Plugin]:
    return discover(entry_points(group=GROUP))


def discover(entries: Iterable[EntryPoint]) -> list[Plugin]:
    """The plugins whose entry point names a module with `PLUGIN`, by id. A plugin that
    fails to load, repeats an id, takes a kernel namespace or shadows a contract operation
    is logged and skipped."""
    plugins: dict[str, Plugin] = {}
    for entry in sorted(entries, key=lambda e: e.name):
        try:
            plugin = getattr(entry.load(), "PLUGIN", None)
        except Exception:
            log.exception("plugin %s (%s) failed to load", entry.name, entry.value)
            continue
        if not isinstance(plugin, Plugin):
            log.error("plugin %s (%s): PLUGIN is not a Plugin", entry.name, entry.value)
        elif plugin.id in KERNEL_NAMESPACES:
            log.error("plugin %s: id %r names kernel operations; skipped", entry.name, plugin.id)
        elif plugin.id in plugins:
            log.error("plugin %s: id %r is taken; skipped", entry.name, plugin.id)
        else:
            plugins[plugin.id] = plugin
    contract_ops = contract_operations(plugins.values())
    found: list[Plugin] = []
    for plugin in sorted(plugins.values(), key=lambda p: p.id):
        # The registry keeps the first spec of an id, so the clash would hide one of them.
        if clash := sorted(
            op for op in plugin.operations if _own(plugin, op) and op in contract_ops
        ):
            log.error("plugin %s: %s is a contract operation; skipped", plugin.id, clash[0])
            continue
        found.append(plugin)
    return found


def contract_operations(plugins: Iterable[Plugin]) -> set[str]:
    """The ids of the contract operations the plugins implement."""
    return {op for p in plugins for op in p.operations if not _own(p, op)}


def entity_types(plugins: Sequence[Plugin]) -> dict[str, type[EntityType]]:
    """Type id -> class for every entity type the plugins use, contract types included."""
    types: dict[str, type[EntityType]] = {}
    for plugin in plugins:
        targets = (s.entity_type for s in plugin.operations.values() if s.entity_type)
        for cls in (*plugin.types, *targets):
            types[cls.type_id(plugin.id)] = cls
    return types


def _own(plugin: Plugin, op: str) -> bool:
    return op.startswith(f"{plugin.id}.")
