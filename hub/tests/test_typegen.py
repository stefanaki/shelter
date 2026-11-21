"""`shelter typegen`: the JSON Schema the web's TypeScript types are generated from."""

import json
from pathlib import Path
from typing import Any

import pytest
from live import NOTES
from shelter.automation import PLUGIN as AUTOMATION
from shelter.cli import main
from shelter.discovery import installed
from shelter.typegen import (
    SDK_TYPES,
    TV_TYPES,
    all_schemas,
    api_schema,
    plugin_schemas,
    tv_schema,
)


def test_the_cli_prints_the_api_schema_by_the_file_it_generates(
    capsys: pytest.CaptureFixture[str],
) -> None:
    main(["typegen"])

    printed = json.loads(capsys.readouterr().out)
    assert printed == all_schemas(installed())
    assert printed["files"][SDK_TYPES] == api_schema()
    assert printed["files"][TV_TYPES] == tv_schema()


def test_the_tv_app_gets_the_socket_pairing_and_screen_types() -> None:
    schema = tv_schema()

    assert schema["title"] == "ShelterTvApi"
    assert set(schema["required"]) == {
        "HelloMsg",
        "ChannelMsg",
        "PairStart",
        "PairCheck",
        "PairStartOut",
        "PairCheckOut",
        "Stream",
        "Hello",
        "Report",
        "Reply",
    }
    assert "SyncMsg" not in schema["$defs"]


def test_a_plugin_s_entity_types_go_to_its_ui_in_the_repository(tmp_path: Path) -> None:
    ui = tmp_path / "plugins" / "notes" / "ui"
    (ui / "src").mkdir(parents=True)

    schemas = plugin_schemas([NOTES], repo=tmp_path, locate=lambda _: ui)

    (schema,) = schemas.values()
    assert list(schemas) == ["plugins/notes/ui/src/types.gen.ts"]
    assert schema["title"] == "NotesTypes"
    assert schema["required"] == ["Note"]
    assert schema["$defs"]["Note"]["properties"] == {"text": {"type": "string"}}


def test_the_automations_ui_gets_the_records_its_queries_return() -> None:
    schemas = plugin_schemas([AUTOMATION])

    schema = schemas["hub/src/shelter/automation/ui/src/types.gen.ts"]
    assert schema["title"] == "AutomationTypes"
    assert schema["required"] == ["Run", "SavedAutomation", "StepOperation"]
    assert {"StepResult", "TimeTrigger", "StateCondition", "Delay", "Step"} <= schema[
        "$defs"
    ].keys()


def test_a_plugin_without_ui_sources_in_the_repository_gets_no_types(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    built_only = repo / "plugins" / "notes" / "ui"
    built_only.mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere" / "ui"
    (elsewhere / "src").mkdir(parents=True)

    for ui in (None, built_only, elsewhere):
        assert plugin_schemas([NOTES], repo=repo, locate=lambda _, ui=ui: ui) == {}


def test_every_message_both_ways_is_in_the_schema() -> None:
    defs: dict[str, Any] = api_schema()["$defs"]

    hub_messages = {ref["$ref"].rsplit("/", 1)[1] for ref in defs["HubMessage"]["oneOf"]}
    assert hub_messages == {
        "HelloMsg",
        "SyncMsg",
        "ConnectionMsg",
        "StateMsg",
        "ResultMsg",
        "ChannelMsg",
    }
    client_messages = {ref["$ref"].rsplit("/", 1)[1] for ref in defs["ClientMessage"]["oneOf"]}
    assert client_messages == {"CallMsg", "ChannelMsg"}
    for name in ("PairStartOut", "PairCheckOut", "PendingOut", "ConnectionAdminOut"):
        assert name in defs


def test_a_message_s_type_is_a_required_constant() -> None:
    hello = api_schema()["$defs"]["HelloMsg"]

    assert hello["properties"]["type"]["const"] == "hello"
    assert "type" in hello["required"]


def test_fields_carry_no_titles_and_free_json_is_unknown() -> None:
    defs: dict[str, Any] = api_schema()["$defs"]

    assert all("title" not in field for field in defs["EntityOut"]["properties"].values())
    assert defs["ResultMsg"]["properties"]["result"]["$ref"] == "#/$defs/JsonValue"
    assert defs["JsonValue"]["tsType"] == "unknown"


def test_the_contract_types_values_are_in_the_schema() -> None:
    defs: dict[str, Any] = api_schema()["$defs"]

    assert {"Television", "TvApp", "TvInput"} <= defs.keys()
    assert "on" in defs["Television"]["required"]
    media = {"MediaSource", "MediaPlayer", "MediaPage", "MediaItem", "MediaTrack"}
    assert media | {"Stream", "SubtitleTrack"} <= defs.keys()
    assert {"MediaDetail", "MediaSection", "MediaPerson"} <= defs.keys()
    assert {"backdrop", "saved"} <= defs["MediaItem"]["properties"].keys()
    assert {"shuffle", "repeat"} <= defs["MediaPlayer"]["properties"].keys()
    assert "active" in defs["AudioOutput"]["required"]
    assert "triggers" in defs["Automation"]["properties"]
