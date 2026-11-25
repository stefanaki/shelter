"""Every shipped plugin's settings form: no JSON, and the markers, titles and examples it uses."""

import ast
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.forms import form_of
from shelter.forms.corpus import find_form_values
from shelter_core import FormSpec, Plugin
from shelter_core.form_spec import (
    ChoiceNode,
    ListNode,
    NumberNode,
    ObjectNode,
    SecretNode,
    Slot,
    SlotGroup,
    TextNode,
)

PLUGINS = installed()

KERNEL = Path(__file__).resolve().parents[1] / "src" / "shelter"
# v2's migrations made the tables of its built-in plugins, and the one-shot cutover adds
# their connections (§5.7, §10): history, not plugins the kernel knows.
V2_HISTORY = (KERNEL / "db" / "migrations", KERNEL / "import_v2")


def test_the_kernel_names_no_plugin() -> None:
    ids = {plugin.id for plugin in PLUGINS}
    named: list[str] = []
    for module in sorted(KERNEL.rglob("*.py")):
        if any(history in module.parents for history in V2_HISTORY):
            continue
        for node in ast.walk(ast.parse(module.read_text())):
            if isinstance(node, ast.Constant) and node.value in ids:
                named.append(f"{module.relative_to(KERNEL)}:{node.lineno} {node.value!r}")
    assert named == []


def test_every_shipped_plugin_s_form_values_are_in_its_folder() -> None:
    found = {plugin.id for plugin in PLUGINS if find_form_values(plugin) is not None}
    assert found == {
        "automation",
        "jellyfin",
        "k8s",
        "lgtv",
        "news",
        "notify",
        "pipewire",
        "spotify",
        "tapo",
        "weather",
        "webcam",
    }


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
        "agent",
        "automation",
        "jellyfin",
        "k8s",
        "lgtv",
        "media",
        "news",
        "pipewire",
        "spotify",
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
        ("jellyfin", ("url",), "Server URL", None),
        ("k8s", ("server",), "API server", None),
        ("k8s", ("ca_cert",), "CA certificate", None),
        ("k8s", ("ignore_alerts",), "Ignored alerts", None),
        ("k8s", ("poll_seconds",), "Poll interval", "s"),
        ("k8s", ("alerts_poll_seconds",), "Alerts poll interval", "s"),
        ("lgtv", ("host",), "Address", None),
        ("lgtv", ("mac",), "MAC address", None),
        ("lgtv", ("client_key",), "Pairing", None),
        ("lgtv", ("devmode_token",), "Developer Mode token", None),
        ("news", ("max_items",), "Headlines per group", None),
        ("news", ("poll_seconds",), "Poll interval", "s"),
        ("pipewire", ("outputs", "sink"), "Wired sink", None),
        ("pipewire", ("outputs", "bluetooth"), "Bluetooth address", None),
        ("pipewire", ("poll_seconds",), "Poll interval", "s"),
        ("spotify", ("refresh_token",), "Spotify account", None),
        ("spotify", ("players", "data_dir"), "Data folder", None),
        ("spotify", ("players", "pipewire_device"), "PipeWire node", None),
        ("spotify", ("soloist_binary",), "Soloist program", None),
        ("spotify", ("other_devices",), "Show as players", None),
        ("spotify", ("ignore",), "Ignored devices", None),
        ("tapo", ("username",), "Email", None),
        ("tapo", ("hosts",), "Addresses", None),
        ("tapo", ("poll_seconds",), "Poll interval", "s"),
        ("tapo", ("rediscover_seconds",), "Search interval", "s"),
        ("weather", ("latitude",), "Latitude", "°"),
        ("weather", ("longitude",), "Longitude", "°"),
        ("weather", ("timezone",), "Time zone", None),
        ("weather", ("alert_hours",), "Alerts ahead", "h"),
        ("weather", ("poll_minutes",), "Poll interval", "min"),
        ("webcam", ("device",), "Camera", None),
        ("webcam", ("width",), "Width", "px"),
        ("webcam", ("height",), "Height", "px"),
        ("webcam", ("fps",), "Frame rate", "fps"),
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
        ("k8s", "poll_seconds", "s"),
        ("k8s", "alerts_poll_seconds", "s"),
        ("news", "poll_seconds", "s"),
        ("pipewire", "poll_seconds", "s"),
        ("tapo", "poll_seconds", "s"),
        ("tapo", "rediscover_seconds", "s"),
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

    assert polls - NOT_POLLING == {
        ("k8s", "poll_seconds"),
        ("k8s", "alerts_poll_seconds"),
        ("news", "poll_seconds"),
        ("pipewire", "poll_seconds"),
        ("tapo", "poll_seconds"),
        ("tapo", "rediscover_seconds"),
        ("weather", "poll_minutes"),
    }


def test_spotify_groups_its_account_its_soloist_players_and_other_devices() -> None:
    spotify = fields("spotify")
    groups = {
        name: (s.group.title, s.group.collapsed) if s.group else None for name, s in spotify.items()
    }
    token = spotify["refresh_token"].node

    assert groups == {
        "client_id": ("Account", False),
        "refresh_token": ("Account", False),
        "name": None,
        "players": ("Soloist players", False),
        "soloist_api_key": ("Soloist players", False),
        "soloist_binary": ("Soloist players", False),
        "other_devices": ("Other devices", False),
        "ignore": ("Other devices", False),
    }
    assert isinstance(token, SecretNode)
    assert token.managed
    assert spotify["ignore"].placeholder == "Kitchen"


def test_kubernetes_groups_its_cluster_and_its_monitoring() -> None:
    groups = {
        name: (s.group.title, s.group.collapsed) if s.group else None
        for name, s in fields("k8s").items()
    }
    ca_cert = fields("k8s")["ca_cert"].node

    assert groups == {
        "server": ("Cluster", False),
        "token": ("Cluster", False),
        "ca_cert": ("Cluster", False),
        "prometheus": ("Monitoring", False),
        "alertmanager": ("Monitoring", False),
        "ignore_alerts": ("Monitoring", False),
        "poll_seconds": ("Advanced", True),
        "alerts_poll_seconds": ("Advanced", True),
    }
    assert isinstance(ca_cert, TextNode)
    assert (ca_cert.format, ca_cert.label, ca_cert.nullable) == ("code", "CA certificate", True)


def test_a_webcam_s_picture_is_a_collapsed_group_with_units() -> None:
    webcam = fields("webcam")

    picture = {
        n for n, s in webcam.items() if s.group == SlotGroup(title="Picture", collapsed=True)
    }
    units = {n: s.node.unit for n, s in webcam.items() if isinstance(s.node, NumberNode)}

    assert picture == {"width", "height", "fps"}
    assert units == {"width": "px", "height": "px", "fps": "fps"}


def test_the_weather_s_unit_reads_as_degrees() -> None:
    unit = fields("weather")["temperature_unit"].node

    assert isinstance(unit, ChoiceNode)
    assert [(o.value, o.label) for o in unit.options] == [("celsius", "°C"), ("fahrenheit", "°F")]
    assert fields("weather")["timezone"].placeholder == "Europe/Athens"


def test_pipewire_s_outputs_take_titles_and_examples() -> None:
    outputs = fields("pipewire")["outputs"].node
    assert isinstance(outputs, ListNode)
    assert isinstance(outputs.item, ObjectNode)
    output = {s.name: s for s in outputs.item.fields}

    assert outputs.help is not None and outputs.help.startswith("A speaker or a headset")
    assert output["bluetooth"].placeholder == "AA:BB:CC:DD:EE:FF"
    assert fields("pipewire")["players"].placeholder == "spotify.pc"


@pytest.mark.parametrize("plugin", PLUGINS, ids=lambda p: p.id)
def test_no_help_holds_an_example_or_a_command(plugin: Plugin) -> None:
    for text in helps(form_of(plugin.settings)):
        assert "e.g." not in text, text
        assert "`" not in text, text
        assert "[{" not in text, text
