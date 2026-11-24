"""The form spec: a closed tree of nodes that the SDK draws. The hub compiles it from a
model's JSON Schema."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue

type Choice = str | int | float | bool
type Bound = int | float
type TextFormat = Literal[
    "plain",
    "multiline",
    "code",
    "url",
    "email",
    "ip",
    "path",
    "date",
    "time",
    "datetime",
    "duration",
]
# any: the type takes any JSON value. unknown: a shape the compiler does not know.
# failed: the compiler failed, so the whole form is JSON.
type JsonReason = Literal["any", "unknown", "failed"]


class _Spec(BaseModel):
    # Defaults required in the schema: the hub always sends every field.
    model_config = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class _Node(_Spec):
    label: str | None = None
    help: str | None = None
    nullable: bool = False


class TextNode(_Node):
    kind: Literal["text"] = "text"
    format: TextFormat = "plain"
    min_length: int | None = None
    max_length: int | None = None
    pattern: str | None = None
    suggest: str | None = Field(default=None, description="The plugin's suggestion source")


class NumberNode(_Node):
    kind: Literal["number"] = "number"
    integer: bool = False
    minimum: Bound | None = None
    maximum: Bound | None = None
    exclusive_minimum: Bound | None = None
    exclusive_maximum: Bound | None = None
    multiple_of: Bound | None = None
    unit: str | None = None


class BooleanNode(_Node):
    kind: Literal["boolean"] = "boolean"


class ChoiceOption(_Spec):
    value: Choice
    label: str


class ChoiceNode(_Node):
    kind: Literal["choice"] = "choice"
    options: list[ChoiceOption]


class SecretNode(_Node):
    kind: Literal["secret"] = "secret"
    multiline: bool = False
    managed: bool = Field(
        default=False, description="Set by the plugin's own flow; nobody types it"
    )


class Default(_Spec):
    """A slot's default, which may be null."""

    value: JsonValue


class SlotGroup(_Spec):
    title: str
    collapsed: bool = False


class Slot(_Spec):
    """A field of an object."""

    name: str = Field(description="The wire key: the field's alias")
    node: "Node"
    required: bool
    default: Default | None = Field(default=None, description="None: no default")
    group: SlotGroup | None = None
    placeholder: str | None = Field(default=None, description="The first of the field's examples")


class ObjectNode(_Node):
    kind: Literal["object"] = "object"
    fields: list[Slot]


class ListNode(_Node):
    kind: Literal["list"] = "list"
    item: "Node"
    min_items: int | None = None
    max_items: int | None = None
    unique: bool = False


class TupleNode(_Node):
    kind: Literal["tuple"] = "tuple"
    items: list["Node"]


class MapNode(_Node):
    kind: Literal["map"] = "map"
    key: TextNode
    value: "Node"


class UnionVariant(_Spec):
    tag: Choice | None = Field(description="The tag's value; None in a union without a tag")
    label: str
    node: "Node"


class UnionNode(_Node):
    kind: Literal["union"] = "union"
    tag: str | None = Field(
        default=None, description="The discriminator's key, if the union has one"
    )
    variants: list[UnionVariant]


class RefNode(_Node):
    kind: Literal["ref"] = "ref"
    name: str = Field(description="The key of its node in the form's defs")


class ConstNode(_Node):
    """Not shown; sent when its slot has a value (stored, or required)."""

    kind: Literal["const"] = "const"
    value: JsonValue


class JsonNode(_Node):
    """The fallback: a JSON editor for this part, with its own JSON Schema."""

    model_config = ConfigDict(serialize_by_alias=True, validate_by_name=True)

    kind: Literal["json"] = "json"
    schema_: dict[str, JsonValue] = Field(alias="schema")
    reason: JsonReason


# Titled: as `Node` in TypeScript it would shadow the DOM's global.
type Node = Annotated[
    TextNode
    | NumberNode
    | BooleanNode
    | ChoiceNode
    | SecretNode
    | ObjectNode
    | ListNode
    | TupleNode
    | MapNode
    | UnionNode
    | RefNode
    | ConstNode
    | JsonNode,
    Field(discriminator="kind", title="FormNode"),
]


class FormSpec(_Spec):
    """A form: its root object and the nodes of the recursive models it holds, by name."""

    root: ObjectNode | JsonNode = Field(discriminator="kind")
    defs: dict[str, Node] = Field(default_factory=dict[str, Node])
