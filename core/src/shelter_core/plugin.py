"""Plugin: the static description of a plugin, checked when it is defined."""

import re
import types
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import get_args, get_origin

from pydantic import BaseModel

from shelter_core.catalog import connection_operations, entity_operations
from shelter_core.connection import Connection
from shelter_core.entities import Entity
from shelter_core.errors import PluginContractError
from shelter_core.forms import SuggestSource, suggest_sources
from shelter_core.settings import Settings
from shelter_core.specs import OperationSpec
from shelter_core.state import State

_PLUGIN_ID = re.compile(r"^[a-z][a-z0-9_]*$")


@dataclass(frozen=True, slots=True, eq=False)
class Plugin:
    """A plugin: `PLUGIN = Plugin("tapo", "TP-Link Tapo", Tapo, types=[Light])`.

    `types`: its entity types, so its catalog is known while no connection runs.
    `guidance`: added to the agent's prompt while the plugin runs. `suggest`: the sources
    that its settings' `Suggest` markers name, by name. `models`: the bodies a client reads
    that no operation returns (a push message), so typegen writes them too. `operations`:
    the catalog, the connection's operations and those of every type.
    """

    id: str
    name: str
    connection: type[Connection[Settings]]
    types: Sequence[type[Entity[State]]] = ()
    guidance: str = ""
    start_timeout: float = 30.0
    suggest: Mapping[str, SuggestSource] = field(default_factory=dict[str, SuggestSource])
    models: Sequence[type[BaseModel]] = ()
    settings: type[Settings] = field(init=False)
    operations: Mapping[str, OperationSpec] = field(init=False)

    def __post_init__(self) -> None:
        if not _PLUGIN_ID.match(self.id):
            raise PluginContractError(f"plugin id {self.id!r} must match {_PLUGIN_ID.pattern}")
        if self.start_timeout <= 0:
            raise PluginContractError(f"{self.id}: start_timeout must be positive")
        _check_implemented(self.id, self.connection)
        type_ids: set[str] = set()
        for entity_class in self.types:
            if entity_class.helper:
                raise PluginContractError(
                    f"{self.id}: {entity_class.__name__} is a helper, not an entity type"
                )
            if entity_class.type_id in type_ids:
                raise PluginContractError(
                    f"{self.id}: two of its types have the id {entity_class.type_id}"
                )
            type_ids.add(entity_class.type_id)
            _check_implemented(self.id, entity_class)
        operations = connection_operations(self.connection, self.id)
        for entity_class in self.types:
            # Types that share an interface share its operations.
            operations |= entity_operations(entity_class)
        names = [model.__name__ for model in self.models]
        if twice := sorted({name for name in names if names.count(name) > 1}):
            raise PluginContractError(f"{self.id}: two of its models are named {twice[0]}")
        object.__setattr__(self, "types", tuple(self.types))
        object.__setattr__(self, "models", tuple(self.models))
        object.__setattr__(self, "settings", _settings_type(self.connection))
        object.__setattr__(self, "operations", operations)
        _check_suggest(self.id, self.settings, self.suggest)


def _check_implemented(plugin: str, cls: type) -> None:
    if missing := sorted(getattr(cls, "__abstractmethods__", ())):
        raise PluginContractError(
            f"{plugin}: {cls.__name__} does not implement {', '.join(missing)}"
        )


def _check_suggest(plugin: str, settings: type[Settings], suggest: Mapping[str, object]) -> None:
    named = suggest_sources(settings)
    if named is None:
        return  # no schema, so no form: the hub shows the settings as JSON
    if missing := sorted(named - suggest.keys()):
        raise PluginContractError(f"{plugin}: no suggest source {', '.join(missing)}")
    if unused := sorted(suggest.keys() - named):
        raise PluginContractError(f"{plugin}: no Suggest marker names {', '.join(unused)}")


def _settings_type(cls: type) -> type[Settings]:
    """`S` of the `Connection[S]` that `cls` subclasses."""
    for klass in cls.__mro__:
        for base in types.get_original_bases(klass):
            origin = get_origin(base)
            if isinstance(origin, type) and issubclass(origin, Connection):
                (settings,) = get_args(base)
                if isinstance(settings, type) and issubclass(settings, Settings):
                    return settings
    raise PluginContractError(f"{cls.__name__} must subclass Connection[<its Settings>]")
