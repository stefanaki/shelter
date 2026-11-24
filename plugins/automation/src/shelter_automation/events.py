"""The events an event trigger may wait for, from the catalog's entity types, and whether a
dotted path names a field of one."""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field, JsonValue
from shelter_core import Catalog, EventInfo


class EventType(BaseModel):
    model_config = ConfigDict(frozen=True, serialize_by_alias=True, validate_by_name=True)

    id: str = Field(description="The event's type id, e.g. hue.pressed")
    schema_: dict[str, JsonValue] = Field(alias="schema", description="Its fields' JSON Schema")


class TypeEvents(BaseModel):
    """The events that the entities of a type emit."""

    model_config = ConfigDict(frozen=True)

    type: str = Field(description="The entity type id")
    events: list[EventType]


def type_events(catalog: Catalog) -> list[TypeEvents]:
    """Every entity type that emits events, by id."""
    return [
        TypeEvents(
            type=info.id,
            events=[EventType(id=e.id, schema=dict(e.schema)) for e in info.events],
        )
        for info in catalog.types()
        if info.events
    ]


def events_of(catalog: Catalog, types: tuple[str, ...]) -> dict[str, EventInfo]:
    """The events an entity of these types emits, by id."""
    found: dict[str, EventInfo] = {}
    for info in catalog.types():
        if info.id in types:
            found |= {event.id: event for event in info.events}
    return found


def has_field(schema: Mapping[str, JsonValue], path: str) -> bool:
    """Whether a dotted path names a field of a JSON Schema: a property, an item of an array
    (by its index) or a value of a map, in any variant of a union."""
    defs = schema.get("$defs")
    nodes: list[JsonValue] = [dict(schema)]
    for key in path.split("."):
        nodes = [inner for node in nodes for inner in _inner(node, key, defs)]
        if not nodes:
            return False
    return True


def _inner(node: JsonValue, key: str, defs: JsonValue) -> list[JsonValue]:
    found: list[JsonValue] = []
    for variant in _variants(node, defs):
        properties = variant.get("properties")
        items = variant.get("items")
        more = variant.get("additionalProperties")
        if isinstance(properties, dict) and key in properties:
            found.append(properties[key])
        elif isinstance(items, dict) and key.isdigit():
            found.append(items)
        elif isinstance(more, dict):
            found.append(more)
    return found


def _variants(node: JsonValue, defs: JsonValue) -> list[dict[str, JsonValue]]:
    """`node` with its `$ref` followed, or each member of its union."""
    if not isinstance(node, dict):
        return []
    ref = node.get("$ref")
    if isinstance(ref, str) and isinstance(defs, dict):
        return _variants(defs.get(ref.rpartition("/")[2]), defs)
    union = node.get("anyOf", node.get("oneOf"))
    if isinstance(union, list):
        return [found for member in union for found in _variants(member, defs)]
    return [node]
