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
    (by its index) or a value of a map, in any variant of a union. Below a value the schema
    does not limit, any path passes, as a reference to it may reach anything."""
    defs = schema.get("$defs")
    nodes: list[JsonValue] = [dict(schema)]
    for key in path.split("."):
        variants = [variant for node in nodes for variant in _variants(node, defs)]
        if any(_open(variant, key) for variant in variants):
            return True
        nodes = [inner for variant in variants for inner in _inner(variant, key)]
        if not nodes:
            return False
    return True


# Keywords that limit what a value may be; a schema with none of them takes any value.
_LIMITS = frozenset(
    {"type", "properties", "items", "prefixItems", "additionalProperties", "enum", "const"}
)


def _open(variant: dict[str, JsonValue], key: str) -> bool:
    """Whether `variant` takes any value at `key`."""
    if not _LIMITS & variant.keys():
        return True
    properties = variant.get("properties")
    named = isinstance(properties, dict) and key in properties
    return variant.get("additionalProperties") is True and not named


def _inner(variant: dict[str, JsonValue], key: str) -> list[JsonValue]:
    properties = variant.get("properties")
    items = variant.get("items")
    more = variant.get("additionalProperties")
    if isinstance(properties, dict) and key in properties:
        return [properties[key]]
    if isinstance(items, dict) and key.isdigit():
        return [items]
    if isinstance(more, dict):
        return [more]
    return []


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
