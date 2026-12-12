from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Annotated, cast

from pydantic import BaseModel, ConfigDict, Field, JsonValue, StringConstraints
from shelter_core import (
    TARGET_PARAM,
    TARGETS_KEY,
    Caller,
    Catalog,
    EntityInfo,
    OperationSpec,
    PluginInfo,
)

from shelter_agent.messages import ToolDef

SHOW = "show"
STATE = "state"
REMEMBER = "remember"
FORGET = "forget"
OWN_TOOLS = frozenset({SHOW, STATE, REMEMBER, FORGET})
MAX_FACT_CHARS = 300
# With values of up to 6000 characters, a result that leaves room for the history.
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
    fact: Annotated[str, Field(description="Its id in the 'Remembered' list")]


@dataclass(frozen=True, slots=True)
class Tool:
    definition: ToolDef
    # The operation id, or the name of one of the agent's own tools.
    op: str
    confirm: bool = False

    @property
    def name(self) -> str:
        return self.definition.name


@dataclass(frozen=True, slots=True)
class Toolset:
    """What the agent may use for one client while the home stays as it is."""

    # By name.
    tools: Mapping[str, Tool]
    # The plugins with a running connection.
    running: tuple[PluginInfo, ...]
    # The entities the client may see, by id.
    entities: tuple[EntityInfo, ...]

    def sees(self, entity_id: str) -> bool:
        return any(entity.id == entity_id for entity in self.entities)


def toolset(
    catalog: Catalog, entities: Sequence[EntityInfo], caller: Caller, *, own_plugin: str
) -> Toolset:
    """The tools `caller` may use now, on the entities it may see. The plugins exclude
    `own_plugin`, the agent's."""
    visible = tuple(
        sorted(
            (entity for entity in entities if entity.visible_to(caller.role)),
            key=lambda entity: entity.id,
        )
    )
    tools: dict[str, Tool] = {}
    for spec in catalog.operations():
        if (tool := _tool(catalog, spec, caller)) is not None:
            tools[tool.name] = tool
    tools |= {tool.name: tool for tool in _own_tools(caller, visible)}
    if caller.role == "owner":
        running = tuple(
            plugin for plugin in catalog.plugins() if plugin.running and plugin.id != own_plugin
        )
    else:
        visible_conns = {entity.connection for entity in visible}
        tool_ops = {tool.op for tool in tools.values()}
        running = tuple(
            plugin
            for plugin in catalog.plugins()
            if plugin.running
            and plugin.id != own_plugin
            and (
                any(conn in visible_conns for conn in plugin.connections)
                or any(op.startswith(f"{plugin.id}.") for op in tool_ops)
            )
        )
    return Toolset(tools, running, visible)


def _tool(catalog: Catalog, spec: OperationSpec, caller: Caller) -> Tool | None:
    """`spec` as a tool for `caller`, if it may call it on something now."""
    if not spec.meta.agent or (caller.role == "guest" and not spec.meta.guests):
        return None
    schema = clean(catalog.schema(spec.id, caller=caller))
    targets = schema.pop(TARGETS_KEY, None)
    if not isinstance(targets, list) or not targets:
        return None
    properties = cast(dict[str, JsonValue], schema.get("properties", {}))
    what = "connection" if spec.target is None else "entity"
    target: dict[str, JsonValue] = {
        "type": "string",
        "enum": targets,
        "description": f"The {what} to call it on",
    }
    required = cast(list[JsonValue], schema.get("required", []))
    schema["properties"] = {TARGET_PARAM: target, **properties}
    schema["required"] = [TARGET_PARAM, *required]
    description = spec.meta.description
    if spec.meta.confirm:
        description += " The person is asked to approve each call."
    name = spec.id.replace(".", "_")
    return Tool(
        ToolDef(name=name, description=description, parameters=schema),
        spec.id,
        spec.meta.confirm,
    )


def _own_tools(caller: Caller, entities: tuple[EntityInfo, ...]) -> list[Tool]:
    tools: list[Tool] = []
    if entities:
        schema = clean(ShowArgs.model_json_schema())
        _enum(schema, "entities", [entity.id for entity in entities], items=True)
        tools.append(
            _own(
                SHOW,
                "Show the live cards of some entities in the reply. Use it when the person asks "
                "to see or check something, and when the answer is about some entities' state "
                "(which lights are offline, what is playing); the cards carry the numbers, so "
                "don't repeat them.",
                schema,
            )
        )
        schema = clean(StateArgs.model_json_schema())
        _enum(schema, "entities", [entity.id for entity in entities], items=True)
        tools.append(
            _own(
                STATE,
                "Read entities' full current values as JSON: what the 'Home right now' "
                "summary leaves out, such as a forecast's hours or a player's tracks. Their "
                "cards come with the reply.",
                schema,
            )
        )
    if caller.role == "owner":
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
                "Forget a remembered fact, by its id in the 'Remembered' list.",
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
        return cast(T, [clean(value) for value in node])
    if not isinstance(node, dict):
        return node
    out: dict[str, JsonValue] = {}
    for key, value in node.items():
        if key == "title" and isinstance(value, str):
            continue
        if key in ("properties", "$defs") and isinstance(value, dict):
            # Maps of name to schema: their keys are names, not keywords.
            out[key] = {name: clean(schema) for name, schema in value.items()}
        else:
            out[key] = clean(value)
    return cast(T, out)
