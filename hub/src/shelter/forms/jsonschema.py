"""Reading the JSON Schema pydantic writes: references, unions and typed values."""

from collections.abc import Iterator, Mapping

from pydantic import JsonValue

type Schema = dict[str, JsonValue]

_DEFS = "#/$defs/"
# A schema without any of these keys takes any value.
_SHAPE_KEYS = frozenset(
    {
        "$ref",
        "additionalProperties",
        "allOf",
        "anyOf",
        "const",
        "enum",
        "items",
        "not",
        "oneOf",
        "prefixItems",
        "properties",
        "type",
    }
)


def takes_any(schema: Schema) -> bool:
    return _SHAPE_KEYS.isdisjoint(schema)


def def_name(ref: str) -> str:
    return ref.removeprefix(_DEFS)


def refs(value: JsonValue) -> Iterator[str]:
    """Every `$ref` inside `value`, outside its `$defs`."""
    if isinstance(value, dict):
        if isinstance(ref := value.get("$ref"), str):
            yield ref
        for key, inner in value.items():
            if key != "$defs":
                yield from refs(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from refs(inner)


def recursive_defs(defs: Mapping[str, Schema]) -> frozenset[str]:
    """The definitions that refer to themselves, directly or through others."""
    edges = {name: {def_name(ref) for ref in refs(body)} for name, body in defs.items()}

    def holds_itself(start: str) -> bool:
        seen: set[str] = set()
        pending = list(edges[start])
        while pending:
            name = pending.pop()
            if name == start:
                return True
            if name not in seen and name in edges:
                seen.add(name)
                pending += edges[name]
        return False

    return frozenset(name for name in defs if holds_itself(name))


def with_defs(schema: Schema, defs: Mapping[str, Schema]) -> Schema:
    """`schema` with the definitions it refers to, so it stands alone."""
    names: set[str] = set()
    pending: list[JsonValue] = [schema]
    while pending:
        for name in map(def_name, refs(pending.pop())):
            if name in defs and name not in names:
                names.add(name)
                pending.append(defs[name])
    if not names:
        return schema
    return {**schema, "$defs": {name: defs[name] for name in sorted(names)}}


def union_key(schema: Schema) -> str | None:
    """`anyOf` or `oneOf`, whichever `schema` has."""
    return next((k for k in ("anyOf", "oneOf") if isinstance(schema.get(k), list)), None)


def is_null(schema: JsonValue) -> bool:
    return isinstance(schema, dict) and schema.get("type") == "null"


def without(schema: Schema, key: str) -> Schema:
    return {k: v for k, v in schema.items() if k != key}


def as_list(value: JsonValue) -> list[JsonValue]:
    return value if isinstance(value, list) else []


def as_str(value: JsonValue) -> str | None:
    return value if isinstance(value, str) else None


def as_int(value: JsonValue) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def as_number(value: JsonValue) -> int | float | None:
    return value if isinstance(value, int | float) and not isinstance(value, bool) else None
