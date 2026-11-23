"""Plugin: the static description of a plugin, checked when it is defined."""

import re
import types
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import get_args, get_origin

from shelter_core.connection import Connection
from shelter_core.contract import contract_namespace, has_default
from shelter_core.entities import EntityType
from shelter_core.errors import PluginContractError
from shelter_core.forms import SuggestSource, suggest_sources
from shelter_core.operations import OperationSpec, operation_meta, read_operation
from shelter_core.settings import Settings

_PLUGIN_ID = re.compile(r"^[a-z][a-z0-9_]*$")


@dataclass(frozen=True, slots=True, eq=False)
class Plugin:
    """A plugin: `PLUGIN = Plugin("tapo", "TP-Link Tapo", Tapo, types=[Light])`.

    `types`: the plugin's own entity types. `guidance`: added to the agent's prompt while
    the plugin runs. `single`: exactly one connection, always on (plugins shipped with the
    hub). `suggest`: the sources that its settings' `Suggest` markers name, by name.
    """

    id: str
    name: str
    connection: type[Connection[Settings]]
    types: Sequence[type[EntityType]] = ()
    guidance: str = ""
    start_timeout: float = 30.0
    single: bool = False
    suggest: Mapping[str, SuggestSource] = field(default_factory=dict[str, SuggestSource])
    settings: type[Settings] = field(init=False)
    operations: Mapping[str, OperationSpec] = field(init=False)

    def __post_init__(self) -> None:
        if not _PLUGIN_ID.match(self.id):
            raise PluginContractError(f"plugin id {self.id!r} must match {_PLUGIN_ID}")
        if self.start_timeout <= 0:
            raise PluginContractError(f"{self.id}: start_timeout must be positive")
        if missing := sorted(getattr(self.connection, "__abstractmethods__", ())):
            raise PluginContractError(f"{self.id}: does not implement {', '.join(missing)}")
        operations = _read_operations(self.id, self.connection)
        for spec in operations.values():
            target = spec.entity_type
            if target is not None and not target.contract and target not in self.types:
                raise PluginContractError(
                    f"{spec.id}: entity type {target.type_name()} is not in the plugin's types"
                )
        object.__setattr__(self, "settings", _settings_type(self.connection))
        object.__setattr__(self, "operations", operations)
        if (named := suggest_sources(self.settings)) is None:
            return  # no schema, so no form: the hub shows the settings as JSON
        if missing := sorted(named - self.suggest.keys()):
            raise PluginContractError(f"{self.id}: no suggest source {', '.join(missing)}")
        if unused := sorted(self.suggest.keys() - named):
            raise PluginContractError(f"{self.id}: no Suggest marker names {', '.join(unused)}")


def _read_operations(plugin: str, cls: type[Connection[Settings]]) -> dict[str, OperationSpec]:
    """Every operation of `cls`: its own as `<plugin>.<method>`, a contract's as
    `<namespace>.<method>` with the contract's signature and metadata."""
    if plugin in {contract_namespace(klass) for klass in cls.__mro__}:
        raise PluginContractError(f"plugin id {plugin!r} is the namespace of a contract")
    specs: dict[str, OperationSpec] = {}
    names = {name for klass in cls.__mro__ for name in vars(klass)}
    for name in sorted(names):
        declared = [k for k in cls.__mro__ if operation_meta(vars(k).get(name)) is not None]
        if not declared:
            continue
        if name in vars(Connection):
            raise PluginContractError(f"{plugin}: {name} is a Connection member, not an operation")
        contracts = [k for k in declared if contract_namespace(k) is not None]
        if len(contracts) > 1:
            declared_by = [k.__name__ for k in contracts]
            raise PluginContractError(f"{plugin}: contracts {declared_by} both declare {name}")
        if contracts and len(declared) > 1:
            raise PluginContractError(
                f"{plugin}: {name} is a contract operation; implement it without a decorator"
            )
        # An own operation may be overridden with its decorator; the most derived one counts.
        owner = declared[0]
        fn = vars(owner)[name]
        meta = operation_meta(fn)
        assert meta is not None
        namespace = contract_namespace(owner)
        if namespace is not None and getattr(cls, name) is fn and not has_default(fn):
            raise PluginContractError(f"{plugin}: does not implement {namespace}.{name}")
        if namespace is None and getattr(cls, name) is not fn:
            raise PluginContractError(
                f"{plugin}: an override of operation {name} needs its decorator"
            )
        spec = read_operation(f"{namespace or plugin}.{name}", fn, meta)
        specs[spec.id] = spec
    return specs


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
