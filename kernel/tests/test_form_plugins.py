"""Every shipped plugin's settings form: no JSON, and the markers, titles and examples it uses."""

import pytest
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.forms import form_of
from shelter_core import FormSpec, Plugin
from shelter_core.form_spec import (
    ChoiceNode,
    ListNode,
    NumberNode,
    ObjectNode,
    SecretNode,
    Slot,
    SlotGroup,
)

PLUGINS = installed()


def json_nodes(form: FormSpec) -> list[tuple[str, str]]:
    """Where the form falls back to JSON, as dotted paths, with the reason."""
    found: list[tuple[str, str]] = []

    def walk(value: JsonValue, path: str) -> None:
        if isinstance(value, dict):
            if value.get("kind") == "json":
                found.append((path, str(value.get("reason"))))
            for key, inner in value.items():
                walk(inner, f"{path}.{key}")
        elif isinstance(value, list):
            for index, inner in enumerate(value):
                walk(inner, f"{path}.{index}")

    walk(form.model_dump(mode="json"), "form")
    return found


def test_every_shipped_plugin_is_installed() -> None:
    assert {p.id for p in PLUGINS} >= {"agent", "automation", "lgtv", "weather"}


@pytest.mark.parametrize("plugin", PLUGINS, ids=lambda p: p.id)
def test_a_plugin_s_settings_compile_without_json(plugin: Plugin) -> None:
    form = form_of(plugin.settings)

    assert json_nodes(form) == []
    assert form.root.kind == "object"


@pytest.mark.parametrize("plugin", PLUGINS, ids=lambda p: p.id)
def test_a_plugin_s_operations_are_json_only_where_any_value_goes(plugin: Plugin) -> None:
    for spec in plugin.operations.values():
        reasons = {reason for _, reason in json_nodes(form_of(spec.args))}
        assert reasons <= {"any"}, spec.id
        if spec.meta.ui:
            assert not reasons, spec.id


def test_a_step_s_arguments_are_json_at_their_values() -> None:
    (automation,) = (p for p in PLUGINS if p.id == "automation")

    found = json_nodes(form_of(automation.operations["automation.save"].args))

    assert found
    assert all(path.endswith(".value") and reason == "any" for path, reason in found)


def fields(plugin_id: str) -> dict[str, Slot]:
    """The top-level slots of a shipped plugin's settings form, by name."""
    (plugin,) = (p for p in PLUGINS if p.id == plugin_id)
    root = form_of(plugin.settings).root
    assert isinstance(root, ObjectNode)
    return {s.name: s for s in root.fields}


def helps(form: FormSpec) -> list[str]:
    found: list[str] = []

    def walk(value: JsonValue) -> None:
        if isinstance(value, dict):
            if isinstance(text := value.get("help"), str):
                found.append(text)
            for inner in value.values():
                walk(inner)
        elif isinstance(value, list):
            for inner in value:
                walk(inner)

    walk(form.model_dump(mode="json"))
    return found


def test_an_lg_tv_s_pairing_key_is_managed_and_its_dev_mode_token_advanced() -> None:
    lgtv = fields("lgtv")
    key, token = lgtv["client_key"].node, lgtv["devmode_token"].node

    assert isinstance(key, SecretNode)
    assert isinstance(token, SecretNode)
    assert (key.managed, key.label) == (True, "Pairing")
    assert not token.managed
    assert lgtv["devmode_token"].group == SlotGroup(title="Advanced", collapsed=True)


def slot_at(plugin_id: str, path: tuple[str, ...]) -> Slot:
    """The slot at `path` in a plugin's settings form: field names, through list items."""
    found = fields(plugin_id)[path[0]]
    for name in path[1:]:
        node = found.node
        if isinstance(node, ListNode):
            node = node.item
        assert isinstance(node, ObjectNode)
        found = next(s for s in node.fields if s.name == name)
    return found


@pytest.mark.parametrize(
    ("plugin_id", "path", "label", "unit"),
    [
        ("lgtv", ("host",), "Address", None),
        ("lgtv", ("mac",), "MAC address", None),
        ("lgtv", ("client_key",), "Pairing", None),
        ("lgtv", ("devmode_token",), "Developer Mode token", None),
        ("weather", ("latitude",), "Latitude", "°"),
        ("weather", ("longitude",), "Longitude", "°"),
        ("weather", ("timezone",), "Time zone", None),
        ("weather", ("alert_hours",), "Alerts ahead", "h"),
        ("weather", ("poll_minutes",), "Poll interval", "min"),
    ],
)
def test_a_field_s_label_and_unit(
    plugin_id: str, path: tuple[str, ...], label: str, unit: str | None
) -> None:
    node = slot_at(plugin_id, path).node

    assert node.label == label
    assert (node.unit if isinstance(node, NumberNode) else None) == unit


@pytest.mark.parametrize(
    ("plugin_id", "name", "unit"),
    [
        ("weather", "poll_minutes", "min"),
    ],
)
def test_a_polling_interval_is_advanced_with_its_unit(plugin_id: str, name: str, unit: str) -> None:
    found = fields(plugin_id)[name]

    assert isinstance(found.node, NumberNode)
    assert found.node.unit == unit
    assert found.group == SlotGroup(title="Advanced", collapsed=True)


# Durations named like a polling interval that are not one.
NOT_POLLING = {("agent", "session_idle_minutes")}


def test_no_other_field_is_a_polling_interval() -> None:
    polls = {
        (p.id, name)
        for p in PLUGINS
        for name in fields(p.id)
        if "poll" in name or name.endswith(("_seconds", "_minutes"))
    }

    assert polls - NOT_POLLING == {("weather", "poll_minutes")}


def test_the_weather_s_unit_reads_as_degrees() -> None:
    unit = fields("weather")["temperature_unit"].node

    assert isinstance(unit, ChoiceNode)
    assert [(o.value, o.label) for o in unit.options] == [("celsius", "°C"), ("fahrenheit", "°F")]
    assert fields("weather")["timezone"].placeholder == "Europe/Athens"


@pytest.mark.parametrize("plugin", PLUGINS, ids=lambda p: p.id)
def test_no_help_holds_an_example_or_a_command(plugin: Plugin) -> None:
    for text in helps(form_of(plugin.settings)):
        assert "e.g." not in text, text
        assert "`" not in text, text
        assert "[{" not in text, text
