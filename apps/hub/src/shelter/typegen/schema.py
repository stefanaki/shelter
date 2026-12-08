import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal, cast

from pydantic import BaseModel, JsonValue, TypeAdapter
from shelter_core import OperationSpec

type Mode = Literal["validation", "serialization"]

# Pydantic gives every field a title; as TS they would become one alias per field.
_VERBATIM = {"default", "discriminator", "enum", "const", "examples"}
_TYPED = {"type", "$ref", "anyOf", "oneOf", "allOf", "enum", "const", "properties", "items"}


@dataclass(frozen=True, slots=True)
class Named:
    """A model or a `type` alias that the file declares under its own name. `mode`: what a
    client receives is read as serialized; what it sends, as the hub validates it."""

    name: str
    mode: Mode
    adapter: TypeAdapter[Any]

    @classmethod
    def model(cls, model: type[BaseModel], mode: Mode) -> "Named":
        return cls(model.__name__, mode, TypeAdapter[Any](model))


@dataclass(frozen=True, slots=True)
class TypesFile:
    """`operations` become the map `operations_name`, `{"<op id>": {args, result}}`, as the
    SDK's `operations<Ops>()` reads it."""

    title: str
    description: str
    types: Sequence[Named] = ()
    operations: Mapping[str, OperationSpec] = field(default_factory=dict[str, OperationSpec])
    operations_name: str = "Operations"


def pascal(name: str) -> str:
    """`tapo.light.set` -> `TapoLightSet`, `media_player` -> `MediaPlayer`, `k8s` -> `K8S`."""
    words = "".join(part.capitalize() for part in name.replace(".", "_").split("_"))
    # As json-schema-to-typescript names a type, so the schema's name is the TypeScript one.
    return re.sub(r"(?<=\d)[a-z]", lambda letter: letter.group().upper(), words)


def file_schema(file: TypesFile) -> dict[str, JsonValue]:
    """Raises `RuntimeError` when a named type has no definition of its own name: pydantic
    renames a model whose schema differs between the two modes."""
    inputs: list[tuple[tuple[str, str], Mode, TypeAdapter[Any]]] = [
        (("type", entry.name), entry.mode, entry.adapter) for entry in file.types
    ]
    for spec in file.operations.values():
        inputs.append((("args", spec.id), "validation", TypeAdapter[Any](spec.args)))
        inputs.append((("result", spec.id), "serialization", spec.result))
    keys, top = TypeAdapter.json_schemas(inputs, ref_template="#/$defs/{model}")
    defs: dict[str, Any] = dict(top.get("$defs", {}))
    found = {key: schema for (key, _), schema in keys.items()}

    names = [entry.name for entry in file.types]
    if missing := [n for n in names if found[("type", n)] != {"$ref": f"#/$defs/{n}"}]:
        raise RuntimeError(f"types without a plain definition: {missing}")
    properties: dict[str, Any] = {n: {"$ref": f"#/$defs/{n}"} for n in names}
    if file.operations:
        defs[file.operations_name] = _operations_map(file, found, defs)
        properties[file.operations_name] = {"$ref": f"#/$defs/{file.operations_name}"}
    return {
        "title": file.title,
        "description": file.description,
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
        "$defs": {name: _clean(d, top=True) for name, d in sorted(defs.items())},
    }


def _operations_map(
    file: TypesFile, found: Mapping[tuple[str, str], Any], defs: dict[str, Any]
) -> dict[str, Any]:
    """Each operation's argument model moves to the definition `<Op id>Args`; one that the
    file refers to elsewhere stays, and the map gets a copy. With no arguments it is
    `Record<string, never>`, which takes `{}` only."""
    entries: dict[str, Any] = {}
    for op in sorted(file.operations):
        ref: str = found[("args", op)]["$ref"]
        args_name = f"{pascal(op)}Args"
        if args_name in defs:
            raise RuntimeError(f"{op}: the name {args_name} is taken")
        model = ref.rsplit("/", 1)[1]
        others = [schema for key, schema in found.items() if key != ("args", op)]
        if f'"{ref}"' in json.dumps([others, defs]):
            args = {**defs[model], "title": args_name}
        else:
            args = {**defs.pop(model), "title": args_name}
        if not args.get("properties"):
            # An empty interface would take any object; the hub refuses every key.
            args["tsType"] = "Record<string, never>"
        defs[args_name] = args
        entries[op] = {
            "type": "object",
            "properties": {
                "args": {"$ref": f"#/$defs/{args_name}"},
                "result": found[("result", op)],
            },
            "required": ["args", "result"],
            "additionalProperties": False,
        }
    return {
        "title": file.operations_name,
        "description": "Each operation's arguments and result, by operation id.",
        "type": "object",
        "properties": entries,
        "required": list(entries),
        "additionalProperties": False,
    }


def _clean(node: Any, *, top: bool = False) -> Any:
    """A schema node without per-field titles, with untyped nodes (`JsonValue`) as `unknown`,
    a reference with a description beside it under `allOf`, and a message's `type` required
    even where it has a default."""
    if isinstance(node, list):
        return [_clean(v) for v in cast(list[Any], node)]
    if not isinstance(node, dict):
        return node
    out: dict[str, Any] = {}
    for key, value in cast(dict[str, Any], node).items():
        if key == "title" and not top:
            continue
        if key in _VERBATIM:
            out[key] = value
        elif key in ("properties", "$defs"):
            out[key] = {k: _clean(v) for k, v in cast(dict[str, Any], value).items()}
        else:
            out[key] = _clean(value)
    if "$ref" in out and "description" in out:
        # json-schema-to-typescript drops a description beside a reference; under `allOf`
        # the field keeps it and its type's name.
        out = {key: value for key, value in out.items() if key != "$ref"} | {
            "allOf": [{"$ref": out["$ref"]}]
        }
    if "const" in out.get("properties", {}).get("type", {}):
        required: list[str] = out.get("required", [])
        out["required"] = required if "type" in required else ["type", *required]
    if not out.keys() & _TYPED:
        out["tsType"] = "unknown"
    return out
