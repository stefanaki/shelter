"""Every shipped plugin's settings and every operation shown in forms compile without JSON."""

import pytest
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.forms import FormSpec, form_of
from shelter_core import Plugin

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
    assert {p.id for p in PLUGINS} >= {
        "automation",
        "jellyfin",
        "k8s",
        "lgtv",
        "news",
        "notify",
        "pipewire",
        "screen",
        "spotify",
        "streams",
        "tapo",
        "weather",
        "webcam",
    }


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
