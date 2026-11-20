"""`shelter typegen`: the JSON Schema the web's TypeScript types are generated from."""

import json
from typing import Any

import pytest
from shelter.cli import main
from shelter.typegen import SDK_TYPES, api_schema


def test_the_cli_prints_the_api_schema_by_the_file_it_generates(
    capsys: pytest.CaptureFixture[str],
) -> None:
    main(["typegen"])

    printed = json.loads(capsys.readouterr().out)
    assert printed == {"files": {SDK_TYPES: api_schema()}}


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
