"""The agent's tools: operations from the catalog (§4.3), and five of its own.

An operation becomes a tool as it is: its id with the dot as an underscore, its description,
and its argument schema with the entities the role may target. Each run starts with the
core set; `load_tools` adds one plugin's own operations for the rest of the conversation
(D19). `state` reads entities' full values as a client does.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Annotated, cast

from pydantic import BaseModel, ConfigDict, Field, JsonValue, StringConstraints
from shelter_core import Entity, OperationSpec, Plugin, Role

from shelter.advanced import Topology
from shelter.agent.messages import ToolDef
from shelter.operations import Operations

SHOW = "show"
STATE = "state"
REMEMBER = "remember"
FORGET = "forget"
LOAD_TOOLS = "load_tools"
OWN_TOOLS = frozenset({SHOW, STATE, REMEMBER, FORGET, LOAD_TOOLS})
# Plugin operations in the core set beside the contract operations.
CORE_OPERATIONS = frozenset({"automation.run"})
MAX_FACT_CHARS = 300
# With values of up to 4000 characters, a result that leaves room for the history.
MAX_STATE_ENTITIES = 3


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ShowArgs(_Args):
    entities: Annotated[
        list[str], Field(min_length=1, max_length=12, description="Entities to show as cards")
    ]


class StateArgs(_Args):
    entities: Annotated[
        list[str],
        Field(min_length=1, max_length=MAX_STATE_ENTITIES, description="Entities to read"),
    ]


class RememberArgs(_Args):
    fact: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_FACT_CHARS)
    ]


class ForgetArgs(_Args):
    fact: Annotated[int, Field(description="Its number in the 'Remembered' list")]


class LoadArgs(_Args):
    plugin: str


@dataclass(frozen=True, slots=True)
class Tool:
    definition: ToolDef
    # The operation id, or the name of one of the agent's own tools.
    operation: str
    confirm: bool = False

    @property
    def name(self) -> str:
        return self.definition.name


@dataclass(frozen=True, slots=True)
class Toolset:
    """What one role's agent may use while the topology stays as it is."""

    core: Mapping[str, Tool]
    # By plugin id: the plugin's own operations, which `load_tools` adds.
    plugins: Mapping[str, Mapping[str, Tool]]
    running: tuple[Plugin, ...]
    # The entities the role may see, by id.
    entities: tuple[Entity, ...]

    def available(self, loaded: Iterable[str]) -> dict[str, Tool]:
        """The tools by name: the core set and those of the `loaded` plugins."""
        tools = dict(self.core)
        for plugin in loaded:
            for name, tool in self.plugins.get(plugin, {}).items():
                tools.setdefault(name, tool)
        return tools

    def sees(self, entity_id: str) -> bool:
        return any(e.id == entity_id for e in self.entities)


class Toolbox:
    """Toolsets by role, built on first use and dropped when the topology changes."""

    def __init__(self, operations: Operations, topology: Topology) -> None:
        self._operations = operations
        self._topology = topology
        self._cache: dict[Role, Toolset] = {}
        topology.on_change(lambda _: self._cache.clear())

    def toolset(self, role: Role) -> Toolset:
        toolset = self._cache.get(role)
        if toolset is None:
            toolset = self._cache[role] = self._build(role)
        return toolset

    def _build(self, role: Role) -> Toolset:
        topology = self._topology
        entities = tuple(
            sorted(
                (
                    e
                    for c in topology.connections()
                    for e in topology.entities(c)
                    if role == "owner" or e.guests
                ),
                key=lambda e: e.id,
            )
        )
        running = tuple(self._operations.running_plugins())
        plugin_ids = {p.id for p in running}
        core: dict[str, Tool] = {}
        plugins: dict[str, dict[str, Tool]] = {}
        for spec in self._operations.plugin_specs():
            tool = self._tool(spec, role, entities)
            if tool is None:
                continue
            namespace = spec.id.partition(".")[0]
            if spec.id in CORE_OPERATIONS or namespace not in plugin_ids:
                core[tool.name] = tool
            else:
                plugins.setdefault(namespace, {})[tool.name] = tool
        core |= {t.name: t for t in _own_tools(role, entities, sorted(plugins))}
        return Toolset(core, plugins, running, entities)

    def _tool(self, spec: OperationSpec, role: Role, entities: tuple[Entity, ...]) -> Tool | None:
        """`spec` as a tool for `role`, if it may call it on something now."""
        if not spec.meta.agent or (role == "guest" and not spec.meta.guests):
            return None
        serving = self._operations.serving(spec.id)
        if not serving:
            return None
        targets: list[Entity] = []
        if spec.entity_type is not None:
            targets = [
                e
                for e in entities
                if e.connection in serving and issubclass(e.type, spec.entity_type)
            ]
            if not targets:
                return None
        description = spec.meta.description
        if spec.meta.confirm:
            description += " The person is asked to approve each call."
        schema = spec.json_schema(targets, connections=serving)
        name = spec.id.replace(".", "_")
        return Tool(
            ToolDef(name=name, description=description, parameters=clean(schema)),
            spec.id,
            spec.meta.confirm,
        )


def _own_tools(role: Role, entities: tuple[Entity, ...], loadable: list[str]) -> list[Tool]:
    tools: list[Tool] = []
    if entities:
        schema = clean(ShowArgs.model_json_schema())
        _enum(schema, "entities", [e.id for e in entities], items=True)
        tools.append(
            _own(
                SHOW,
                "Show the live cards of some entities in the reply. Use it when the person asks "
                "to see or check something; the cards carry the numbers, so don't repeat them.",
                schema,
            )
        )
        schema = clean(StateArgs.model_json_schema())
        _enum(schema, "entities", [e.id for e in entities], items=True)
        tools.append(
            _own(
                STATE,
                "Read entities' full current values as JSON: what the 'Home right now' "
                "summary leaves out, such as a forecast's hours or a player's tracks.",
                schema,
            )
        )
    if loadable:
        schema = clean(LoadArgs.model_json_schema())
        _enum(schema, "plugin", loadable)
        tools.append(
            _own(
                LOAD_TOOLS,
                "Add a plugin's own tools for the rest of the conversation. Call it before "
                "using a plugin that the 'Plugins' list says has tools to load.",
                schema,
            )
        )
    if role == "owner":
        tools.append(
            _own(
                REMEMBER,
                "Remember a lasting fact about the home or the person's preferences (a "
                "nickname for a device, a usual volume). One short sentence. Not for one-off "
                "requests.",
                clean(RememberArgs.model_json_schema()),
            )
        )
        tools.append(
            _own(
                FORGET,
                "Forget a remembered fact, by its number in the 'Remembered' list.",
                clean(ForgetArgs.model_json_schema()),
            )
        )
    return tools


def _own(name: str, description: str, schema: dict[str, JsonValue]) -> Tool:
    return Tool(ToolDef(name=name, description=description, parameters=schema), name)


def _enum(
    schema: dict[str, JsonValue], field: str, values: list[str], *, items: bool = False
) -> None:
    properties = cast(dict[str, dict[str, JsonValue]], schema["properties"])
    target = properties[field]
    if items:
        target = cast(dict[str, JsonValue], target["items"])
    target["enum"] = list[JsonValue](values)


def clean[T: JsonValue](node: T) -> T:
    """A JSON Schema without pydantic's `title`s, which cost tokens on every request. A
    property that is itself called `title` is kept."""
    if isinstance(node, list):
        return cast(T, [clean(v) for v in node])
    if not isinstance(node, dict):
        return node
    out: dict[str, JsonValue] = {}
    for key, value in node.items():
        if key == "title" and isinstance(value, str):
            continue
        if key in ("properties", "$defs") and isinstance(value, dict):
            # Maps of name to schema: their keys are names, not keywords.
            out[key] = {k: clean(v) for k, v in value.items()}
        else:
            out[key] = clean(value)
    return cast(T, out)
