import importlib
import json
import sys
import textwrap
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from hub_ops import add_hub_operations
from pydantic import BaseModel, Field, ValidationError
from shelter.cli import main
from shelter.forms.cases import CASES
from shelter.forms.corpus import CORPUS, Corpus
from shelter.operations import HUB_NAMESPACES
from shelter.typegen import TV_TYPES, WIRE_TYPES, generated_files, plugin_types, wire_file
from shelter.typegen.schema import Named, TypesFile, file_schema, pascal
from shelter_core import (
    Connection,
    Entity,
    Plugin,
    Settings,
    State,
    Timestamp,
    action,
    query,
)
from supervision import supervising


class TapeState(State):
    text: str
    length: int


class Entry(BaseModel):
    """A record that a query returns: the UI reads it as the query's result."""

    at: float
    text: str


class Tape(Entity[TapeState], package="tapes"):
    @action("Write on a tape.")
    async def write(self, text: str, repeat: int = 1) -> TapeState:
        return TapeState(text=text * repeat, length=len(text) * repeat)

    @query("A tape's past entries.")
    async def history(self, limit: int = 10) -> list[Entry]:
        return []


class TapesSettings(Settings):
    pass


class Tapes(Connection[TapesSettings]):
    async def start(self) -> None:
        pass

    @action("Rewind every tape.")
    async def rewind(self) -> None:
        pass


TAPES = Plugin("tapes", "Tapes", Tapes, types=[Tape])


class ScreenSettings(Settings):
    allow_any: bool = False


class Screen(Connection[ScreenSettings]):
    async def start(self) -> None:
        pass


SCREEN = Plugin("screen", "Screen", Screen)


def as_json(value: object) -> Any:
    """`value` as plain JSON, to index into it."""
    return json.loads(json.dumps(value))


def wire_defs() -> Any:
    return as_json(file_schema(wire_file()))["$defs"]


def ref_names(refs: list[dict[str, str]]) -> set[str]:
    return {ref["$ref"].rsplit("/", 1)[1] for ref in refs}


def test_the_cli_prints_every_file_by_its_path(capsys: pytest.CaptureFixture[str]) -> None:
    main(["typegen"], plugins=lambda: [TAPES])

    printed = json.loads(capsys.readouterr().out)
    assert printed == {
        "files": as_json(generated_files([TAPES])),
        "plugins": as_json(plugin_types([TAPES])),
    }
    assert printed["files"][WIRE_TYPES] == as_json(file_schema(wire_file()))
    assert CORPUS in printed["files"]


def test_every_message_both_ways_is_in_the_wire() -> None:
    defs = wire_defs()

    assert ref_names(defs["HubMessage"]["oneOf"]) == {
        "HelloMessage",
        "SyncMessage",
        "ConnectionMessage",
        "StateMessage",
        "EventMessage",
        "ResultMessage",
        "ChannelMessage",
    }
    assert ref_names(defs["ClientMessage"]["oneOf"]) == {"CallMessage", "ChannelMessage"}
    pairing = {"PairStart", "PairCheck", "PairStartOut", "PairCheckOut", "PairingNotice"}
    assert pairing | {"PendingOut", "ClientOut", "Call", "Range", "OpenUrl"} <= defs.keys()


def test_the_sdk_gets_the_data_a_query_returns_for_a_page() -> None:
    defs = wire_defs()

    assert {"SeriesData", "Series", "TableData", "TableColumn", "LocalText"} <= defs.keys()
    assert defs["SeriesData"]["properties"]["kind"]["const"] == "series"
    assert "unit" in defs["SeriesData"]["required"]
    assert defs["TableColumn"]["properties"]["label"]["$ref"] == "#/$defs/LocalText"


def test_a_message_s_type_is_a_required_constant() -> None:
    hello = wire_defs()["HelloMessage"]

    assert hello["properties"]["type"]["const"] == "hello"
    assert "type" in hello["required"]


def test_fields_carry_no_titles_and_free_json_is_unknown() -> None:
    defs = wire_defs()

    assert all("title" not in field for field in defs["EntityOut"]["properties"].values())
    assert defs["ResultMessage"]["properties"]["result"]["$ref"] == "#/$defs/JsonValue"
    assert defs["JsonValue"]["tsType"] == "unknown"


class Recording(BaseModel):
    at: Timestamp = Field(description="When it was recorded")


def test_a_field_keeps_its_description_beside_its_named_type() -> None:
    file = TypesFile(
        title="Recordings", description="", types=[Named.model(Recording, "serialization")]
    )

    defs = as_json(file_schema(file))["$defs"]

    assert defs["Recording"]["properties"]["at"] == {
        "allOf": [{"$ref": "#/$defs/Timestamp"}],
        "description": "When it was recorded",
    }


def test_a_value_the_hub_always_sends_is_required() -> None:
    assert wire_defs()["Call"]["required"] == ["target", "op", "args"]


def test_the_sdk_gets_the_form_spec_with_its_kinds_as_a_discriminated_union() -> None:
    defs = wire_defs()

    assert defs["PluginOut"]["properties"]["form"] == {"$ref": "#/$defs/FormSpec"}
    node = defs["Node"]
    assert node["title"] == "FormNode"
    assert node["discriminator"]["propertyName"] == "kind"
    kinds = {"text", "number", "boolean", "choice", "secret", "object", "list", "tuple", "map"}
    kinds |= {"union", "ref", "const", "json"}
    assert set(node["discriminator"]["mapping"]) == kinds
    for ref in node["oneOf"]:
        variant = defs[ref["$ref"].rsplit("/", 1)[1]]
        assert "kind" in variant["required"]
        assert variant["properties"]["kind"]["const"] in kinds


async def test_the_shell_gets_the_hub_s_operations_with_their_results(
    tmp_path: Path,
) -> None:
    defs = wire_defs()
    entries = defs["HubOperations"]["properties"]

    async with supervising(tmp_path, []) as hub:
        add_hub_operations(hub)
        catalog = hub.supervisor.operations.catalog
        assert all(catalog.is_hub(op) for op in entries)
    assert {op.partition(".")[0] for op in entries} == HUB_NAMESPACES
    assert entries["connections.list"]["properties"]["result"] == {
        "type": "array",
        "items": {"$ref": "#/$defs/ConnectionAdminOut"},
    }
    revoke = entries["clients.revoke"]["properties"]
    assert revoke == {"args": {"$ref": "#/$defs/ClientsRevokeArgs"}, "result": {"type": "null"}}
    assert defs["ClientsRevokeArgs"]["title"] == "ClientsRevokeArgs"
    assert defs["ClientsRevokeArgs"]["required"] == ["id"]
    admin = {"ConnectionAdminOut", "SetupOut", "SettingsOut", "PluginOut", "SuggestionOut"}
    assert admin <= defs.keys()
    assert "setup" in defs["ConnectionAdminOut"]["required"]


def test_a_plugin_s_states_and_operations_go_to_its_ui_in_the_repository(
    tmp_path: Path,
) -> None:
    ui = tmp_path / "plugins" / "tapes" / "ui"
    (ui / "src").mkdir(parents=True)

    files = as_json(generated_files([TAPES], repo=tmp_path, locate=lambda _: ui))

    schema = files["plugins/tapes/ui/src/types.gen.ts"]
    assert schema["title"] == "TapesTypes"
    assert schema["required"] == ["TapeState", "TapesOperations"]
    defs = schema["$defs"]
    assert defs["TapeState"]["required"] == ["text", "length"]
    entries = defs["TapesOperations"]["properties"]
    assert set(entries) == {"tapes.rewind", "tapes.tape.write", "tapes.tape.history"}
    assert entries["tapes.tape.write"]["properties"] == {
        "args": {"$ref": "#/$defs/TapesTapeWriteArgs"},
        "result": {"$ref": "#/$defs/TapeState"},
    }
    assert defs["TapesTapeWriteArgs"]["required"] == ["text"]
    assert entries["tapes.tape.history"]["properties"]["result"] == {
        "type": "array",
        "items": {"$ref": "#/$defs/Entry"},
    }
    assert defs["Entry"]["required"] == ["at", "text"]


def test_an_operation_with_no_arguments_takes_an_object_with_no_key(tmp_path: Path) -> None:
    ui = tmp_path / "plugins" / "tapes" / "ui"
    (ui / "src").mkdir(parents=True)

    files = as_json(generated_files([TAPES], repo=tmp_path, locate=lambda _: ui))

    defs = files["plugins/tapes/ui/src/types.gen.ts"]["$defs"]
    assert defs["TapesRewindArgs"]["tsType"] == "Record<string, never>"
    assert "tsType" not in defs["TapesTapeWriteArgs"]


class Ping(BaseModel):
    """A body the shell reads that no operation returns."""

    text: str


class Bell(Connection[TapesSettings]):
    async def start(self) -> None:
        pass

    @query("The bell's key.")
    async def key(self) -> Entry:
        return Entry(at=0, text="")


BELL = Plugin("bell", "Bell", Bell, models=[Ping])


def test_a_plugin_s_models_go_to_its_ui_with_its_states(tmp_path: Path) -> None:
    ui = tmp_path / "plugins" / "tapes" / "ui"
    (ui / "src").mkdir(parents=True)
    tapes = Plugin("tapes", "Tapes", Tapes, types=[Tape], models=[Ping])

    files = as_json(generated_files([tapes], repo=tmp_path, locate=lambda _: ui))

    schema = files["plugins/tapes/ui/src/types.gen.ts"]
    assert schema["required"] == ["TapeState", "Ping", "TapesOperations"]
    assert schema["$defs"]["Ping"]["required"] == ["text"]


def test_every_plugin_s_types_are_given_for_the_shell_to_choose() -> None:
    types = as_json(plugin_types([BELL, TAPES]))

    assert set(types) == {"bell", "tapes"}
    schema = types["bell"]
    assert schema["title"] == "BellTypes"
    assert schema["required"] == ["Ping", "BellOperations"]
    entry = schema["$defs"]["BellOperations"]["properties"]["bell.key"]["properties"]
    assert entry["result"] == {"$ref": "#/$defs/Entry"}
    assert types["tapes"]["required"] == ["TapeState", "TapesOperations"]


def test_an_argument_model_named_elsewhere_in_the_file_keeps_its_definition() -> None:
    spec = TAPES.operations["tapes.tape.write"]
    file = TypesFile(
        title="Shared",
        description="",
        types=[Named.model(spec.args, "validation")],
        operations={spec.id: spec},
    )

    defs = as_json(file_schema(file))["$defs"]

    name = spec.args.__name__
    assert defs[name]["required"] == defs["TapesTapeWriteArgs"]["required"] == ["text"]
    entry = defs["Operations"]["properties"]["tapes.tape.write"]["properties"]
    assert entry["args"] == {"$ref": "#/$defs/TapesTapeWriteArgs"}


def test_a_plugin_without_ui_sources_in_the_repository_gets_no_types(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    built_only = repo / "plugins" / "tapes" / "ui"
    built_only.mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere" / "ui"
    (elsewhere / "src").mkdir(parents=True)

    for ui in (None, built_only, elsewhere):
        files = generated_files([TAPES], repo=repo, locate=lambda _, ui=ui: ui)
        assert set(files) == {WIRE_TYPES, CORPUS}


CLOCK = {
    "__init__.py": """
        from shelter_core import Entity, State, action

        class ClockState(State):
            time: str

        class Clock[S: ClockState](Entity[S]):
            @action("Set the time.")
            async def set_time(self, time: str) -> None: ...
        """,
    "alarm.py": """
        from shelter_core import Entity, State, query

        class AlarmState(State):
            ringing: bool

        class Ringer(Entity[AlarmState], helper=True):
            @query("When it rings next.")
            async def next(self) -> str | None: ...

        class Alarm(Ringer):
            pass
        """,
}


@pytest.fixture
def clock_repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """A repository with the interface package `packages/clock`, importable as
    `shelter_clock`, with its UI in `ui/`, and `packages/bare`, which has no UI."""
    package = tmp_path / "packages" / "clock" / "src" / "shelter_clock"
    package.mkdir(parents=True)
    for name, text in CLOCK.items():
        (package / name).write_text(textwrap.dedent(text))
    ui = tmp_path / "packages" / "clock" / "ui"
    ui.mkdir()
    (ui / "package.json").write_text("{}")
    (tmp_path / "packages" / "bare" / "src" / "shelter_bare").mkdir(parents=True)
    monkeypatch.setattr(sys, "path", [str(package.parent), *sys.path])
    importlib.invalidate_caches()
    yield tmp_path
    for name in [name for name in sys.modules if name.startswith("shelter_clock")]:
        del sys.modules[name]


def test_an_interface_package_s_ui_gets_the_types_its_modules_define(clock_repo: Path) -> None:
    files = as_json(generated_files([], repo=clock_repo))

    assert set(files) == {WIRE_TYPES, CORPUS, "packages/clock/ui/src/types.gen.ts"}
    schema = files["packages/clock/ui/src/types.gen.ts"]
    assert schema["title"] == "ClockTypes"
    assert schema["required"] == ["AlarmState", "ClockState", "ClockOperations"]
    entries = schema["$defs"]["ClockOperations"]["properties"]
    assert set(entries) == {"clock.clock.set_time", "clock.alarm.next"}
    assert entries["clock.alarm.next"]["properties"]["result"] == {
        "anyOf": [{"type": "string"}, {"type": "null"}]
    }


class Clocks(Connection[TapesSettings]):
    async def start(self) -> None:
        pass

    @query("The clocks' time zone.")
    async def zone(self) -> str:
        return "UTC"


def test_the_plugin_named_as_an_interface_has_its_types_in_that_interface_s_ui(
    clock_repo: Path,
) -> None:
    clocks = Plugin("clock", "Clocks", Clocks, models=[Ping])

    files = as_json(generated_files([clocks, BELL], repo=clock_repo, locate=lambda _: None))

    schema = files["packages/clock/ui/src/types.gen.ts"]
    assert schema["required"] == ["AlarmState", "ClockState", "Ping", "ClockOperations"]
    entries = schema["$defs"]["ClockOperations"]["properties"]
    assert set(entries) == {"clock.clock.set_time", "clock.alarm.next", "clock.zone"}


def test_a_plugin_with_a_ui_of_its_own_keeps_its_types_there(clock_repo: Path) -> None:
    ui = clock_repo / "plugins" / "clock" / "ui"
    (ui / "src").mkdir(parents=True)
    clocks = Plugin("clock", "Clocks", Clocks, models=[Ping])

    files = as_json(generated_files([clocks], repo=clock_repo, locate=lambda _: ui))

    assert "Ping" not in files["packages/clock/ui/src/types.gen.ts"]["required"]
    assert "Ping" in files["plugins/clock/ui/src/types.gen.ts"]["required"]


def test_a_plugin_whose_ui_ships_outside_the_repository_keeps_its_types_apart(
    clock_repo: Path, tmp_path_factory: pytest.TempPathFactory
) -> None:
    ui = tmp_path_factory.mktemp("installed") / "ui"
    (ui / "src").mkdir(parents=True)
    clocks = Plugin("clock", "Clocks", Clocks, models=[Ping])

    files = as_json(generated_files([clocks], repo=clock_repo, locate=lambda _: ui))

    assert "Ping" not in files["packages/clock/ui/src/types.gen.ts"]["required"]
    assert set(files) == {WIRE_TYPES, CORPUS, "packages/clock/ui/src/types.gen.ts"}


def test_the_tv_app_gets_the_socket_s_messages_and_the_pairing_bodies(tmp_path: Path) -> None:
    assert TV_TYPES not in generated_files([], repo=tmp_path)
    (tmp_path / "apps" / "tv" / "app" / "src").mkdir(parents=True)

    schema = as_json(generated_files([], repo=tmp_path))[TV_TYPES]

    assert schema["title"] == "ShelterTvApi"
    assert schema["required"] == [
        "HelloMessage",
        "SyncMessage",
        "ConnectionMessage",
        "StateMessage",
        "ChannelMessage",
        "PairStart",
        "PairCheck",
        "PairStartOut",
        "PairCheckOut",
    ]
    assert schema["$defs"]["ChannelMessage"]["additionalProperties"] is True


def test_a_plugin_s_form_values_put_it_in_the_corpus(tmp_path: Path) -> None:
    values = tmp_path / "form_values.json"
    values.write_text(json.dumps([{}, {"allow_any": True}]))

    files = generated_files(
        [TAPES, SCREEN], locate_values=lambda p: values if p is SCREEN else None
    )
    found = Corpus.model_validate(files[CORPUS])

    assert set(found.plugins) == {"screen"}
    assert found.plugins["screen"].values == [{}, {"allow_any": True}]
    models = {case.model.__name__: case.model for case in CASES}
    assert set(found.cases) == set(models)
    for name, form in found.cases.items():
        assert form.values, name
        for value in form.values:
            models[name].model_validate(value)


def test_form_values_that_do_not_fit_the_settings_are_refused(tmp_path: Path) -> None:
    values = tmp_path / "form_values.json"
    values.write_text(json.dumps([{"allow_any": "sometimes"}]))

    with pytest.raises(ValidationError):
        generated_files([SCREEN], locate_values=lambda _: values)


def test_a_name_is_written_as_the_typescript_compiler_writes_it() -> None:
    # It capitalises a letter after a digit, so the schema's name is the TypeScript name.
    assert pascal("k8s.cpu_by_namespace") == "K8SCpuByNamespace"
    assert pascal("tapo.light.set") == "TapoLightSet"
