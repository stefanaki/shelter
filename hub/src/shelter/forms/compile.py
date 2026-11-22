"""`compile_form`: the JSON Schema of a model into a form spec (§4.1)."""

import logging
from collections.abc import Mapping, Sequence

from pydantic import BaseModel, JsonValue

from shelter.forms.jsonschema import (
    Schema,
    as_int,
    as_list,
    as_number,
    as_str,
    def_name,
    is_null,
    recursive_defs,
    takes_any,
    union_key,
    with_defs,
    without,
)
from shelter.forms.labels import (
    choice_label,
    field_title,
    label_of,
    labelled,
    option,
    placeholder,
    plain_options,
    variant_label,
)
from shelter.forms.schema import FormJsonSchema
from shelter.forms.spec import (
    BooleanNode,
    Choice,
    ChoiceNode,
    ConstNode,
    Default,
    FormSpec,
    JsonNode,
    JsonReason,
    ListNode,
    MapNode,
    Node,
    NumberNode,
    ObjectNode,
    RefNode,
    SecretNode,
    Slot,
    SlotGroup,
    TextFormat,
    TextNode,
    TupleNode,
    UnionNode,
    UnionVariant,
)

log = logging.getLogger(__name__)

_FORMATS: Mapping[str, TextFormat] = {
    "uri": "url",
    "email": "email",
    "ipv4": "ip",
    "ipv6": "ip",
    "ipvanyaddress": "ip",
    "path": "path",
    "file-path": "path",
    "directory-path": "path",
    "date": "date",
    "time": "time",
    "date-time": "datetime",
    "duration": "duration",
}


def form_of(model: type[BaseModel]) -> FormSpec:
    """The form of a settings model or of an operation's arguments."""
    try:
        schema: Schema = model.model_json_schema(schema_generator=FormJsonSchema)
    except Exception:
        log.exception("%s has no JSON Schema; its form is JSON", model.__name__)
        return FormSpec(root=JsonNode(schema={"type": "object"}, reason="failed"))
    return compile_form(schema, name=model.__name__)


def compile_form(schema: Mapping[str, JsonValue], *, name: str = "a model") -> FormSpec:
    """The form of `schema`, from `FormJsonSchema`. A shape the compiler does not know is a
    `json` node for that part only. If the compiler fails, the whole form is one `json`
    node: it always opens. `name` is for the log."""
    try:
        return _Compiler(schema).form()
    except Exception:
        log.exception("cannot compile the form of %s; it is JSON", name)
        return FormSpec(root=JsonNode(schema=dict(schema), reason="failed"))


class _Compiler:
    def __init__(self, schema: Mapping[str, JsonValue]) -> None:
        self._schema = dict(schema)
        defs = schema.get("$defs")
        self._defs = {
            name: body
            for name, body in (defs.items() if isinstance(defs, dict) else ())
            if isinstance(body, dict)
        }
        self._recursive = recursive_defs(self._defs)
        self._used: set[str] = set()

    def form(self) -> FormSpec:
        # A recursive root model is a `$ref`; the root is its object all the same.
        root = self._node(self._schema, None, inline=True)
        if not isinstance(root, ObjectNode):
            raise ValueError(f"the root is a {root.kind} node, not an object")
        defs: dict[str, Node] = {}
        while pending := sorted(self._used - defs.keys()):
            for name in pending:
                defs[name] = self._node(self._defs[name], None)
        return FormSpec(root=root, defs=defs)

    def _flatten(self, schema: Schema, *, inline: bool = False) -> tuple[Schema, bool]:
        """`schema` without what wraps its shape, and whether it is nullable. Wrappers: a
        `$ref` to a model that does not hold itself, a one-member `allOf`, and `null` in a
        union. A wrapper's keys win over those of what it wraps."""
        flat: Schema = dict(schema)
        nullable = False
        while True:
            ref, all_of, union = flat.get("$ref"), flat.get("allOf"), union_key(flat)
            if isinstance(ref, str) and (body := self._defs.get(def_name(ref))) is not None:
                if not inline and def_name(ref) in self._recursive:
                    return flat, nullable
                flat, inline = {**body, **without(flat, "$ref")}, False
            elif isinstance(all_of, list) and len(all_of) == 1 and isinstance(all_of[0], dict):
                flat = {**all_of[0], **without(flat, "allOf")}
            elif union and any(is_null(m) for m in as_list(flat[union])):
                nullable = True
                members: list[JsonValue] = [m for m in as_list(flat[union]) if not is_null(m)]
                if len(members) == 1 and isinstance(members[0], dict):
                    flat = {**members[0], **without(flat, union)}
                else:
                    flat = {**flat, union: members}
            elif isinstance(enum := flat.get("enum"), list) and None in enum:
                nullable = True
                values: list[JsonValue] = [v for v in enum if v is not None]
                flat = {**flat, "enum": values}
            else:
                return flat, nullable

    def _node(self, schema: JsonValue, label: str | None, *, inline: bool = False) -> Node:
        """The node of `schema`. A `label` given wins: a field is labelled by its own title or
        name, never by its model's title."""
        if schema is True:
            schema = {}
        if not isinstance(schema, dict):
            return JsonNode(schema={}, reason="unknown")
        flat, nullable = self._flatten(schema, inline=inline)
        node = self._shape(flat)
        update = {
            "label": label or as_str(flat.get("title")),
            "help": as_str(flat.get("description")) or node.help,
            "nullable": nullable,
        }
        return node.model_copy(update=update)

    def _shape(self, flat: Schema) -> Node:
        if isinstance(ref := flat.get("$ref"), str):
            if (name := def_name(ref)) not in self._recursive:
                return self._json(flat, "unknown")
            self._used.add(name)
            return RefNode(name=name, help=as_str(self._defs[name].get("description")))
        if "const" in flat:
            return ConstNode(value=flat["const"])
        if isinstance(enum := flat.get("enum"), list):
            return self._choice(flat, enum)
        if flat.get("writeOnly") is True:
            return SecretNode(
                multiline="x-shelter-multiline" in flat,
                managed=flat.get("x-shelter-managed") is True,
            )
        if union := union_key(flat):
            return self._union(flat, as_list(flat[union]))
        match flat.get("type"):
            case "string":
                return self._text(flat)
            case "integer" | "number" as kind:
                return self._number(flat, integer=kind == "integer")
            case "boolean":
                return BooleanNode()
            case "array":
                return self._array(flat)
            case "object":
                return self._object(flat)
            case _:
                return self._json(flat, "any" if takes_any(flat) else "unknown")

    def _choice(self, flat: Schema, enum: Sequence[JsonValue]) -> Node:
        values = [v for v in enum if isinstance(v, str | int | float | bool)]
        if not values or len(values) != len(enum):
            return self._json(flat, "unknown")
        if len(values) == 1:
            return ConstNode(value=values[0])
        return ChoiceNode(options=labelled([option(v) for v in values], flat))

    def _text(self, flat: Schema) -> TextNode:
        fmt = _FORMATS.get(as_str(flat.get("format")) or "", "plain")
        if isinstance(multiline := flat.get("x-shelter-multiline"), dict):
            fmt = "code" if multiline.get("code") is True else "multiline"
        return TextNode(
            format=fmt,
            min_length=as_int(flat.get("minLength")),
            max_length=as_int(flat.get("maxLength")),
            pattern=as_str(flat.get("pattern")),
            suggest=as_str(flat.get("x-shelter-suggest")),
        )

    def _number(self, flat: Schema, *, integer: bool) -> NumberNode:
        return NumberNode(
            integer=integer,
            minimum=as_number(flat.get("minimum")),
            maximum=as_number(flat.get("maximum")),
            exclusive_minimum=as_number(flat.get("exclusiveMinimum")),
            exclusive_maximum=as_number(flat.get("exclusiveMaximum")),
            multiple_of=as_number(flat.get("multipleOf")),
            unit=as_str(flat.get("x-shelter-unit")),
        )

    def _array(self, flat: Schema) -> Node:
        if isinstance(prefix := flat.get("prefixItems"), list):
            if flat.get("items") not in (None, False):
                return self._json(flat, "unknown")
            return TupleNode(items=[self._node(item, None) for item in prefix])
        item = self._node(flat.get("items", {}), None)
        return ListNode(
            item=item,
            min_items=as_int(flat.get("minItems")),
            max_items=as_int(flat.get("maxItems")),
            unique=flat.get("uniqueItems") is True,
            # A list of models takes the model's docstring when the field has no description.
            help=item.help if isinstance(item, ObjectNode | RefNode) else None,
        )

    def _object(self, flat: Schema) -> Node:
        properties, extra = flat.get("properties"), flat.get("additionalProperties")
        if isinstance(properties, dict):
            if isinstance(extra, dict) and extra:
                return self._json(flat, "unknown")
            required = set(as_list(flat.get("required")))
            return ObjectNode(
                fields=[self._slot(name, s, name in required) for name, s in properties.items()]
            )
        if extra is False:
            return ObjectNode(fields=[])
        key = self._node(flat.get("propertyNames", {"type": "string"}), None)
        if not isinstance(key, TextNode):
            return self._json(flat, "unknown")
        return MapNode(key=key, value=self._node({} if extra is None else extra, None))

    def _slot(self, name: str, schema: JsonValue, required: bool) -> Slot:
        flat, _ = self._flatten(schema) if isinstance(schema, dict) else ({}, False)
        group = flat.get("x-shelter-group")
        return Slot(
            name=name,
            node=self._node(schema, field_title(schema) or label_of(name)),
            required=required,
            default=Default(value=flat["default"]) if "default" in flat else None,
            group=SlotGroup.model_validate(group) if group is not None else None,
            placeholder=placeholder(flat.get("examples")),
        )

    def _union(self, flat: Schema, members: Sequence[JsonValue]) -> Node:
        nodes = [self._node(member, None) for member in members]
        options = plain_options(nodes)
        if options is not None:
            return ChoiceNode(options=labelled(options, flat))
        discriminator = flat.get("discriminator")
        tag = as_str(discriminator.get("propertyName")) if isinstance(discriminator, dict) else None
        tags = [self._tag_value(member, tag) for member in members] if tag else []
        if tag is None or None in tags:
            return UnionNode(
                variants=[
                    UnionVariant(tag=None, label=variant_label(member, node), node=node)
                    for member, node in zip(members, nodes, strict=True)
                ]
            )
        return UnionNode(
            tag=tag,
            variants=[
                UnionVariant(tag=value, label=node.label or choice_label(value), node=node)
                for value, node in zip(tags, nodes, strict=True)
                if value is not None
            ],
        )

    def _tag_value(self, member: JsonValue, tag: str) -> Choice | None:
        if not isinstance(member, dict):
            return None
        properties = self._flatten(member, inline=True)[0].get("properties")
        field = properties.get(tag) if isinstance(properties, dict) else None
        if not isinstance(field, dict):
            return None
        value = self._flatten(field)[0].get("const")
        return value if isinstance(value, str | int | float | bool) else None

    def _json(self, flat: Schema, reason: JsonReason) -> JsonNode:
        return JsonNode(schema=with_defs(flat, self._defs), reason=reason)
