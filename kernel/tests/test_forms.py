"""The form compiler: a model's JSON Schema into a form spec (§4.1)."""

import json
import logging
from typing import Annotated, Any

import pytest
from form_nodes import node, slot
from pydantic import BaseModel, ConfigDict, Field
from shelter.forms import CHOICE_KEY, compile_form, form_of
from shelter.forms.cases import CASES, Collections, Folder, Marked, Odd, Unions
from shelter_core import FormSpec
from shelter_core.form_spec import (
    ChoiceNode,
    ChoiceOption,
    ConstNode,
    Default,
    JsonNode,
    ListNode,
    MapNode,
    NumberNode,
    ObjectNode,
    RefNode,
    TextNode,
    TupleNode,
    UnionNode,
)


def test_every_case_s_values_are_valid() -> None:
    for case in CASES:
        for value in case.values:
            case.model.model_validate(value)


def test_a_union_with_a_tag_gives_each_variant_by_its_tag_value() -> None:
    link = node(Unions, "link", UnionNode)

    assert link.tag == "kind"
    assert [(v.tag, v.label) for v in link.variants] == [("cable", "Cable"), ("radio", "Wireless")]
    cable = link.variants[0].node
    assert isinstance(cable, ObjectNode)
    assert cable.help == "A wired link."
    assert isinstance(cable.fields[0].node, ConstNode)
    assert cable.fields[0].node.value == "cable"


def test_a_nullable_union_keeps_its_tag() -> None:
    backup = node(Unions, "backup", UnionNode)

    assert backup.nullable
    assert backup.tag == "kind"
    assert slot(Unions, "backup").default is not None


def test_a_union_of_models_without_a_tag_names_each_by_its_model() -> None:
    place = node(Unions, "place", UnionNode)

    assert place.tag is None
    assert [(v.tag, v.label) for v in place.variants] == [(None, "Street"), (None, "Point")]
    assert all(isinstance(v.node, ObjectNode) for v in place.variants)


def test_a_union_of_plain_values_keeps_their_order() -> None:
    port = node(Unions, "port", UnionNode)

    assert port.tag is None
    assert [type(v.node) for v in port.variants] == [NumberNode, TextNode]


def test_a_map_has_a_text_key_and_a_value() -> None:
    limits = node(Collections, "limits", MapNode)

    assert isinstance(limits.key, TextNode)
    assert isinstance(limits.value, NumberNode)
    assert limits.value.integer


def test_a_tuple_has_one_node_per_item() -> None:
    origin = node(Collections, "origin", TupleNode)

    assert [type(item) for item in origin.items] == [NumberNode, NumberNode]


def test_a_list_of_models_has_an_object_item_and_the_model_s_docstring() -> None:
    rules = node(Collections, "rules", ListNode)

    assert isinstance(rules.item, ObjectNode)
    assert [f.name for f in rules.item.fields] == ["resource", "limit", "share"]
    assert rules.help == "A limit on one resource."
    assert (rules.nullable, rules.min_items, rules.max_items) == (True, 1, 10)


def test_a_list_of_choices_and_a_set() -> None:
    days = node(Collections, "days", ListNode)
    tags = node(Collections, "tags", ListNode)

    assert isinstance(days.item, ChoiceNode)
    assert [o.value for o in days.item.options][:2] == ["mon", "tue"]
    assert isinstance(tags.item, TextNode)
    assert tags.unique
    assert tags.max_items == 5


def test_number_enums_are_choices() -> None:
    level = node(Collections, "level", ChoiceNode)
    priority = node(Collections, "priority", ChoiceNode)

    assert [o.value for o in level.options] == [1, 2]
    assert [o.value for o in priority.options] == [1, 2, 3]


def test_a_union_of_choices_is_one_choice() -> None:
    codec = node(Collections, "codec", ChoiceNode)

    assert [(o.value, o.label) for o in codec.options] == [
        ("h264", "H264"),
        ("vp9", "Vp9"),
        ("auto", "Auto"),
    ]


def test_a_literal_of_one_value_is_a_const() -> None:
    assert node(Collections, "version", ConstNode).value == "v1"


def test_an_enum_the_hub_fills_is_a_choice_at_any_length() -> None:
    def field(enum: list[str]) -> dict[str, Any]:
        return {"type": "string", "enum": enum, CHOICE_KEY: True}

    schema: dict[str, Any] = {
        "type": "object",
        "properties": {"entity": field(["notes.diary"]), "effect": field([])},
    }

    root = compile_form(schema).root

    assert isinstance(root, ObjectNode)
    entity, effect = (s.node for s in root.fields)
    assert entity == ChoiceNode(
        label="Entity", options=[ChoiceOption(value="notes.diary", label="Notes.diary")]
    )
    assert effect == ChoiceNode(label="Effect", options=[])


def test_a_recursive_model_compiles_once_into_a_def() -> None:
    form = form_of(Folder)

    assert isinstance(form.root, ObjectNode)
    folders = form.root.fields[1].node
    assert isinstance(folders, ListNode)
    assert folders.item == RefNode(name="Folder", help="A folder and the folders in it.")
    assert folders.help == "A folder and the folders in it."
    inner = form.defs["Folder"]
    assert isinstance(inner, ObjectNode)
    assert inner.fields[1].node == folders
    assert list(form.defs) == ["Folder"]


def test_a_default_factory_s_default_is_in_the_spec() -> None:
    assert slot(Collections, "days").default == Default(value=["sat", "sun"])
    assert slot(Collections, "limits").default == Default(value={})
    assert slot(Marked, "ignore").default == Default(value=["Watchdog"])
    assert slot(Marked, "dark").default == Default(value=None)
    assert slot(Marked, "password").default is None


def test_an_unknown_shape_is_json_for_that_part_only() -> None:
    tally = node(Odd, "tally", JsonNode)
    anything = node(Odd, "anything", JsonNode)

    assert tally.reason == "unknown"
    assert tally.nullable
    assert tally.schema_["additionalProperties"] == {"type": "integer"}
    assert tally.schema_["properties"] == {"name": {"type": "string"}}
    assert anything.reason == "any"


def test_a_json_node_carries_the_definitions_it_refers_to() -> None:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": {"odd": {"not": {"$ref": "#/$defs/Name"}}, "name": {"$ref": "#/$defs/Name"}},
        "$defs": {"Name": {"type": "string"}},
    }

    root = compile_form(schema).root

    assert isinstance(root, ObjectNode)
    odd, name = (s.node for s in root.fields)
    assert isinstance(odd, JsonNode)
    assert odd.schema_ == {"not": {"$ref": "#/$defs/Name"}, "$defs": {"Name": {"type": "string"}}}
    assert isinstance(name, TextNode)


def test_a_compiler_failure_makes_the_whole_form_json(caplog: pytest.LogCaptureFixture) -> None:
    schema: dict[str, Any] = {"type": "string"}

    with caplog.at_level(logging.ERROR):
        form = compile_form(schema, name="Broken")

    assert form.root == JsonNode(schema={"type": "string"}, reason="failed")
    assert form.defs == {}
    assert "Broken" in caplog.text


def test_a_model_without_a_json_schema_gives_a_json_form() -> None:
    class Opaque:
        pass

    class Strange(BaseModel):
        model_config = ConfigDict(arbitrary_types_allowed=True)

        thing: Annotated[Opaque, Field(default_factory=Opaque)]

    assert form_of(Strange).root == JsonNode(schema={"type": "object"}, reason="failed")


def test_the_spec_round_trips_through_json() -> None:
    for case in CASES:
        form = form_of(case.model)
        assert FormSpec.model_validate_json(form.model_dump_json()) == form


def test_a_json_node_sends_its_schema_as_schema() -> None:
    sent = json.loads(node(Odd, "anything", JsonNode).model_dump_json())

    assert sent["schema"] == {"default": None}
