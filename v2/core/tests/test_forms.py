from enum import Enum, IntEnum
from typing import Annotated, Literal, TypedDict

import pytest
from pydantic import BaseModel, ConfigDict, Field
from shelter_core import Connection, Plugin, PluginContractError, Secret, Settings
from shelter_core.forms import (
    ADVANCED,
    Group,
    Labels,
    Managed,
    Multiline,
    Suggest,
    Suggestion,
    SuggestRequest,
    Unit,
    suggest_sources,
)


class Speed(IntEnum):
    SLOW = 1
    FAST = 2


class Marked(Settings):
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = 10
    note: Annotated[str, Multiline(), Group("Notes")] = ""
    script: Annotated[str | None, Multiline(code=True)] = None
    camera: Annotated[str, Suggest("cameras")] = ""
    speed: Annotated[Speed, Labels({Speed.SLOW: "Slow", Speed.FAST: "Fast"})] = Speed.SLOW
    unit: Annotated[Literal["c", "f"], Labels({"c": "°C", "f": "°F"})] = "c"
    token: Annotated[Secret[str] | None, Managed()] = None
    key: Annotated[Secret[str], Multiline()] | None = None


def properties() -> dict[str, dict[str, object]]:
    return Marked.model_json_schema()["properties"]


def test_each_marker_adds_its_key_to_its_field() -> None:
    fields = properties()

    assert fields["poll_seconds"]["x-shelter-unit"] == "s"
    assert fields["poll_seconds"]["x-shelter-group"] == {"title": "Advanced", "collapsed": True}
    assert fields["note"]["x-shelter-group"] == {"title": "Notes", "collapsed": False}
    assert fields["note"]["x-shelter-multiline"] == {"code": False}
    assert fields["script"]["x-shelter-multiline"] == {"code": True}
    assert fields["camera"]["x-shelter-suggest"] == "cameras"
    assert fields["token"]["x-shelter-managed"] is True


def test_labels_name_each_value_by_its_json_value() -> None:
    fields = properties()

    assert fields["speed"]["x-shelter-labels"] == [
        {"value": 1, "label": "Slow"},
        {"value": 2, "label": "Fast"},
    ]
    assert fields["unit"]["x-shelter-labels"] == [
        {"value": "c", "label": "°C"},
        {"value": "f", "label": "°F"},
    ]


def test_a_marked_secret_in_a_union_is_still_a_secret() -> None:
    assert Marked.secret_fields() == frozenset({"token", "key"})
    assert Marked().public().values.keys().isdisjoint({"token", "key"})


def test_markers_are_values() -> None:
    assert Group("Advanced", collapsed=True) == ADVANCED
    assert hash(Labels({"c": "°C"})) == hash(Labels({"c": "°C"}))


def test_a_managed_field_below_the_top_level_is_refused() -> None:
    class Account(BaseModel):
        token: Annotated[str | None, Managed()] = None

    with pytest.raises(PluginContractError, match="accounts: a Managed field must be top-level"):

        class Nested(Settings):  # pyright: ignore[reportUnusedClass]
            accounts: list[Account]


def test_a_managed_item_of_a_list_is_refused() -> None:
    with pytest.raises(PluginContractError, match="keys: a Managed field must be top-level"):

        class Listed(Settings):  # pyright: ignore[reportUnusedClass]
            keys: list[Annotated[str, Managed()]]


def test_a_managed_field_must_be_a_secret() -> None:
    with pytest.raises(PluginContractError, match="pairing: a Managed field must be a Secret"):

        class Plain(Settings):  # pyright: ignore[reportUnusedClass]
            pairing: Annotated[str, Managed()] = ""


def test_a_managed_field_must_have_a_default() -> None:
    with pytest.raises(PluginContractError, match="pairing: a Managed field must have a default"):

        class Required(Settings):  # pyright: ignore[reportUnusedClass]
            pairing: Annotated[Secret[str] | None, Managed()]


def test_a_label_for_an_enum_member_without_a_plain_value_is_refused() -> None:
    class Shape(Enum):
        DOT = (0, 0)

    with pytest.raises(PluginContractError, match="plain value"):
        Labels({Shape.DOT: "Dot"})


type Sink = Annotated[str, Suggest("sinks")]


class Room(TypedDict):
    speaker: Annotated[str, Suggest("speakers")]


class Zone(BaseModel):
    """Holds itself: a zone's zones."""

    player: Annotated[str, Suggest("players")] = ""
    zones: list["Zone"] = Field(default_factory=list["Zone"])


class Rooms(Settings):
    sink: Sink = ""
    rooms: list[Room] = Field(default_factory=list[Room])
    zone: Zone | None = None


class Output(BaseModel):
    sink: Annotated[str, Suggest("sinks")] | None = None
    address: Annotated[str | None, Suggest("devices")] = None


class Outputs(Settings):
    outputs: list[Output] = Field(default_factory=list[Output])
    camera: Annotated[str, Suggest("cameras")] = ""


class Speakers(Connection[Outputs]):
    async def start(self) -> None:
        pass


async def nothing(request: SuggestRequest) -> list[Suggestion]:
    return []


def test_a_plugin_has_a_source_for_each_suggest_marker_nested_ones_too() -> None:
    sources = {"sinks": nothing, "devices": nothing, "cameras": nothing}
    assert suggest_sources(Outputs) == frozenset(sources)

    assert Plugin("speakers", "Speakers", Speakers, suggest=sources).suggest == sources


def test_sources_count_as_the_form_sees_them_through_an_alias_a_typeddict_and_recursion() -> None:
    assert suggest_sources(Rooms) == {"sinks", "speakers", "players"}


class Socket:
    """A type pydantic writes no JSON Schema for."""


class Wiring(Settings):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    socket: Socket | None = None
    sink: Sink = ""


class Wired(Connection[Wiring]):
    async def start(self) -> None:
        pass


def test_settings_without_a_json_schema_skip_the_marker_check() -> None:
    assert suggest_sources(Wiring) is None

    assert Plugin("wired", "Wired", Wired).suggest == {}


def test_a_suggest_marker_without_its_source_is_refused() -> None:
    with pytest.raises(PluginContractError, match="no suggest source devices, sinks"):
        Plugin("speakers", "Speakers", Speakers, suggest={"cameras": nothing})


def test_a_source_that_no_marker_names_is_refused() -> None:
    sources = {"sinks": nothing, "devices": nothing, "cameras": nothing, "players": nothing}
    with pytest.raises(PluginContractError, match="no Suggest marker names players"):
        Plugin("speakers", "Speakers", Speakers, suggest=sources)
