"""Fields of a form: titles, labels, help, markers, formats and limits (§4.1)."""

from enum import IntEnum, StrEnum
from typing import Annotated, Any, TypedDict

from form_nodes import node, slot
from pydantic import BaseModel, ConfigDict, Field
from shelter.forms import FormJsonSchema, compile_form, form_of
from shelter.forms.cases import Collections, Marked, Odd, Radio, Rule, Unions
from shelter_core.form_spec import (
    BooleanNode,
    ChoiceNode,
    JsonNode,
    ListNode,
    NumberNode,
    ObjectNode,
    SecretNode,
    SlotGroup,
    TextNode,
    UnionNode,
)
from shelter_core.forms import ADVANCED


def test_only_the_titles_a_plugin_wrote_reach_the_form() -> None:
    schema = Unions.model_json_schema(schema_generator=FormJsonSchema)
    link = node(Unions, "link", UnionNode)

    assert "title" not in schema
    assert "title" not in schema["$defs"]["Cable"]
    assert schema["$defs"]["Radio"]["title"] == "Wireless"
    assert form_of(Unions).root.label is None
    assert [v.node.label for v in link.variants] == [None, "Wireless"]
    assert node(Marked, "ignore", ListNode).label == "Ignored alerts"


def test_labels_come_from_names_with_acronyms_kept() -> None:
    class Names(BaseModel):
        ca_cert: str
        client_id: str
        soloist_api_key: str
        mac: str
        fps: int
        data_dir: str
        api_url: str = Field(alias="apiUrl")

    root = form_of(Names).root
    assert isinstance(root, ObjectNode)
    assert [(s.name, s.node.label) for s in root.fields] == [
        ("ca_cert", "CA cert"),
        ("client_id", "Client ID"),
        ("soloist_api_key", "Soloist API key"),
        ("mac", "MAC"),
        ("fps", "FPS"),
        ("data_dir", "Data dir"),
        ("apiUrl", "API URL"),
    ]


def test_help_is_the_description_else_the_model_s_docstring() -> None:
    root = form_of(Marked).root

    assert root.help == "Every marker, secret and text format."
    assert node(Odd, "tally", JsonNode).help is not None


def test_each_marker_reaches_its_node_or_slot() -> None:
    poll = slot(Marked, "poll_seconds")
    script = slot(Marked, "script")

    assert isinstance(poll.node, NumberNode)
    assert poll.node.unit == "s"
    assert poll.group == SlotGroup(title=ADVANCED.title, collapsed=True)
    assert script.group == SlotGroup(title="Script", collapsed=False)
    assert node(Marked, "note", TextNode).format == "multiline"
    assert node(Marked, "script", TextNode).format == "code"
    assert node(Marked, "camera", TextNode).suggest == "cameras"
    assert [o.label for o in node(Marked, "unit", ChoiceNode).options] == ["°C", "°F"]
    assert [o.label for o in node(Marked, "level", ChoiceNode).options] == ["Low", "High"]
    assert node(Marked, "token", SecretNode).managed
    assert node(Marked, "key", SecretNode).multiline


def test_secrets_and_their_states() -> None:
    password = node(Marked, "password", SecretNode)
    key = node(Marked, "key", SecretNode)

    assert (password.nullable, password.managed, slot(Marked, "password").required) == (
        False,
        False,
        True,
    )
    assert key.nullable


def test_text_formats_and_a_placeholder() -> None:
    formats = {
        name: node(Marked, name, TextNode).format
        for name in ("url", "host", "folder", "since", "every")
    }

    assert formats == {
        "url": "url",
        "host": "ip",
        "folder": "path",
        "since": "date",
        "every": "duration",
    }
    assert slot(Marked, "url").placeholder == "http://10.0.0.5:8096"
    assert node(Marked, "host", TextNode).nullable


def test_a_list_s_placeholder_is_its_example_s_items() -> None:
    class Players(BaseModel):
        names: list[str] = Field(examples=[["spotify.pc", "spotify.den"]])
        ports: list[int] = Field(examples=[[8554]])
        mixed: list[str | None] = Field(examples=[["a", None]])
        empty: list[str] = Field(examples=[[]])

    assert slot(Players, "names").placeholder == "spotify.pc, spotify.den"
    assert slot(Players, "ports").placeholder == "8554"
    assert slot(Players, "mixed").placeholder == '["a", null]'
    assert slot(Players, "empty").placeholder is None


def test_an_optional_boolean_is_nullable() -> None:
    dark = node(Marked, "dark", BooleanNode)

    assert dark.nullable


class Pace(IntEnum):
    SLOW = 1
    FAST = 2


class Size(TypedDict):
    width: int
    height: int


class Classes(BaseModel):
    speed: Pace = Pace.SLOW
    dims: Size


def test_an_enum_and_a_typed_dict_get_no_title_from_their_class() -> None:
    schema = Classes.model_json_schema(schema_generator=FormJsonSchema)

    assert "title" not in schema["$defs"]["Pace"]
    assert "title" not in schema["$defs"]["Size"]
    assert node(Classes, "speed", ChoiceNode).label == "Speed"
    assert node(Classes, "dims", ObjectNode).label == "Dims"


class Spares(BaseModel):
    spare: Radio | None = None
    titled: Annotated[Radio, Field(title="Spare one")] | None = None


def test_a_field_is_labelled_by_its_own_title_not_its_model_s() -> None:
    link = node(Unions, "link", UnionNode)

    assert node(Spares, "spare", ObjectNode).label == "Spare"
    assert node(Spares, "titled", ObjectNode).label == "Spare one"
    assert link.variants[1].label == "Wireless"


class Mode(StrEnum):
    ON = "on"
    OFF = "off"


class Inner(BaseModel):
    model_config = ConfigDict(title="Mode")

    on: bool = True


class Named(BaseModel):
    mode: Mode = Mode.ON
    inner: Inner = Field(default_factory=Inner)


def test_a_written_title_stays_when_another_class_has_that_name() -> None:
    schema = Named.model_json_schema(schema_generator=FormJsonSchema)

    assert "title" not in schema["$defs"]["Mode"]
    assert schema["$defs"]["Inner"]["title"] == "Mode"


def test_a_field_s_description_wins_over_its_model_s_docstring() -> None:
    first = node(Collections, "first", ObjectNode)

    assert first.help == "The rule checked first"
    assert first.nullable


def test_numbers_and_texts_keep_their_limits() -> None:
    resource = node(Rule, "resource", TextNode)
    limit = node(Rule, "limit", NumberNode)
    share = node(Rule, "share", NumberNode)

    assert (resource.min_length, resource.max_length, resource.pattern) == (1, 20, "^[a-z]+$")
    assert (limit.integer, limit.minimum, limit.maximum) == (True, 1, 1000)
    assert not share.integer
    assert (share.exclusive_minimum, share.exclusive_maximum, share.multiple_of) == (0, 1, 0.05)


def test_an_email_a_time_and_a_date_time_are_text_formats() -> None:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": {"email": {"type": "string", "format": "email"}},
    }
    root = compile_form(schema).root

    assert isinstance(root, ObjectNode)
    assert isinstance(root.fields[0].node, TextNode)
    assert root.fields[0].node.format == "email"
    assert node(Marked, "at", TextNode).format == "time"
    assert node(Marked, "stamp", TextNode).format == "datetime"
