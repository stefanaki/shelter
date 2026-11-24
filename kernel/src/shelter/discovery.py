"""Find installed plugins through the `shelter.plugins` entry-point group."""

import logging
from collections.abc import Iterable
from importlib.metadata import entry_points
from typing import Protocol

from shelter_core import Plugin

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
    fails to load, repeats an id or takes a kernel namespace is logged and skipped."""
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
    return sorted(plugins.values(), key=lambda plugin: plugin.id)
