"""Each row of the step table in `docs/plan-v3.md` slice 39: a v2 step `{op, args}` as the
v3 `Call` it becomes."""

import re
from pathlib import Path

import pytest
from pydantic import JsonValue
from shelter.import_v2.steps import (
    CONFIRMED,
    ON_CONNECTION,
    ON_ENTITY,
    SETUP_ACTIONS,
    Dropped,
    Steps,
    Unmapped,
)
from shelter_core import Call

CONNECTIONS = {"k8s": "k8s", "news": "news", "notify": "notify", "lgtv": "lgtv"}

ROWS: list[tuple[str, dict[str, JsonValue], Call]] = [
    (
        "weather.refresh",
        {"forecast": "weather.home"},
        Call(target="weather.home", op="weather.forecast.refresh"),
    ),
    (
        "tapo.set_light",
        {"light": "tapo.lamp", "on": True, "brightness": 40},
        Call(target="tapo.lamp", op="tapo.light.set", args={"on": True, "brightness": 40}),
    ),
    ("tapo.toggle", {"light": "tapo.lamp"}, Call(target="tapo.lamp", op="tapo.light.toggle")),
    (
        "automation.run",
        {"automation": "automation.evening"},
        Call(target="automation.evening", op="automation.automation.run"),
    ),
    (
        "automation.enable",
        {"automation": "automation.evening", "enabled": False},
        Call(
            target="automation.evening", op="automation.automation.enable", args={"enabled": False}
        ),
    ),
    ("k8s.refresh", {"connection": "k8s"}, Call(target="k8s", op="k8s.refresh")),
    (
        "k8s.cpu_by_namespace",
        {"connection": "k8s", "range": "1h"},
        Call(target="k8s", op="k8s.cpu_by_namespace", args={"range": "1h"}),
    ),
    (
        "k8s.memory_by_namespace",
        {"connection": "k8s", "range": "6h"},
        Call(target="k8s", op="k8s.memory_by_namespace", args={"range": "6h"}),
    ),
    ("k8s.unhealthy_pods", {"connection": "k8s"}, Call(target="k8s", op="k8s.unhealthy_pods")),
    (
        "k8s.query_prometheus",
        {"connection": "k8s", "promql": "up"},
        Call(target="k8s", op="k8s.query_prometheus", args={"promql": "up"}),
    ),
    ("news.refresh", {"connection": "news"}, Call(target="news", op="news.refresh")),
    (
        "tv.power",
        {"tv": "lgtv.tv", "on": True},
        Call(target="lgtv.tv", op="media.tv.power", args={"on": True}),
    ),
    (
        "tv.open",
        {"tv": "lgtv.tv", "app": "netflix"},
        Call(target="lgtv.tv", op="media.tv.open", args={"app": "netflix"}),
    ),
    (
        "tv.remote",
        {"tv": "lgtv.tv", "button": "HOME"},
        Call(target="lgtv.tv", op="media.tv.remote", args={"button": "HOME"}),
    ),
    (
        "tv.toast",
        {"tv": "lgtv.tv", "message": "Dinner"},
        Call(target="lgtv.tv", op="media.tv.toast", args={"message": "Dinner"}),
    ),
    (
        "audio.set_output",
        {"output": "pipewire.speakers", "connection": "pipewire", "sink": "hdmi"},
        Call(
            target="pipewire.speakers",
            op="media.audio_output.set_output",
            args={"connection": "pipewire", "sink": "hdmi"},
        ),
    ),
    (
        "audio.set_volume",
        {"output": "pipewire.speakers", "level": 30, "muted": False},
        Call(
            target="pipewire.speakers",
            op="media.audio_output.set_volume",
            args={"level": 30, "muted": False},
        ),
    ),
    (
        "audio.connect",
        {"output": "pipewire.headset", "connected": True},
        Call(target="pipewire.headset", op="media.audio_output.connect", args={"connected": True}),
    ),
    (
        "pipewire.scan_bluetooth",
        {"bluetooth": "pipewire.bluetooth", "seconds": 10},
        Call(target="pipewire.bluetooth", op="pipewire.bluetooth.scan", args={"seconds": 10}),
    ),
    (
        "pipewire.add_bluetooth",
        {"bluetooth": "pipewire.bluetooth", "address": "AA:BB", "name": "Headset"},
        Call(
            target="pipewire.bluetooth",
            op="pipewire.bluetooth.add",
            args={"address": "AA:BB", "name": "Headset"},
        ),
    ),
    (
        "jellyfin.set_played",
        {"source": "jellyfin.library", "item": "ep1", "played": True},
        Call(
            target="jellyfin.library",
            op="jellyfin.library.set_played",
            args={"item": "ep1", "played": True},
        ),
    ),
    (
        "spotify.save",
        {"source": "spotify.library", "item": "track:1", "saved": True},
        Call(
            target="spotify.library",
            op="spotify.library.save",
            args={"item": "track:1", "saved": True},
        ),
    ),
    (
        "spotify.add_to_queue",
        {"player": "spotify.kitchen", "item": "track:1"},
        Call(target="spotify.kitchen", op="spotify.player.add_to_queue", args={"item": "track:1"}),
    ),
    (
        "spotify.activate",
        {"player": "spotify.kitchen"},
        Call(target="spotify.kitchen", op="spotify.player.activate"),
    ),
    (
        "spotify.queue",
        {"player": "spotify.kitchen"},
        Call(target="spotify.kitchen", op="spotify.player.queue"),
    ),
    (
        "media.play",
        {"player": "screen.living_room", "item": "jellyfin.library:ep1", "position": 30},
        Call(
            target="media.living_room",
            op="media.player.play",
            args={"item": "jellyfin.library:ep1", "position": 30},
        ),
    ),
    (
        "media.control",
        {"player": "screen.living_room", "command": "pause"},
        Call(target="media.living_room", op="media.player.control", args={"command": "pause"}),
    ),
    (
        "media.seek",
        {"player": "screen.living_room", "position": 90},
        Call(target="media.living_room", op="media.player.seek", args={"position": 90}),
    ),
    (
        "media.volume",
        {"player": "spotify.kitchen", "level": 20},
        Call(target="spotify.kitchen", op="media.player.volume", args={"level": 20}),
    ),
    (
        "media.select_track",
        {"player": "screen.living_room", "track": "sub-2"},
        Call(target="media.living_room", op="media.player.select_track", args={"track": "sub-2"}),
    ),
    (
        "media.shuffle",
        {"player": "spotify.kitchen", "on": True},
        Call(target="spotify.kitchen", op="media.player.shuffle", args={"on": True}),
    ),
    (
        "media.repeat",
        {"player": "screen.living_room", "mode": "all"},
        Call(target="media.living_room", op="media.player.repeat", args={"mode": "all"}),
    ),
    (
        "media.browse",
        {"source": "jellyfin.library", "node": "movies", "sort": "title"},
        Call(
            target="jellyfin.library",
            op="media.library.browse",
            args={"node": "movies", "sort": "title"},
        ),
    ),
    (
        "media.search",
        {"source": "spotify.library", "query": "Abba"},
        Call(target="spotify.library", op="media.library.search", args={"query": "Abba"}),
    ),
    (
        "media.detail",
        {"source": "jellyfin.library", "item": "film1"},
        Call(target="jellyfin.library", op="media.library.detail", args={"item": "film1"}),
    ),
    (
        "media.home",
        {"source": "jellyfin.library"},
        Call(target="jellyfin.library", op="media.library.home"),
    ),
    (
        "screen.watch",
        {"player": "screen.living_room", "video": "tapo.door_camera"},
        Call(target="media.living_room", op="media.player.play", args={"item": "tapo.door_camera"}),
    ),
]


@pytest.mark.parametrize(("op", "args", "call"), ROWS, ids=[row[0] for row in ROWS])
def test_a_row_of_the_table_becomes_its_call(
    op: str, args: dict[str, JsonValue], call: Call
) -> None:
    assert Steps(CONNECTIONS).call(op, args) == call


PLAN = Path(__file__).parents[2] / "docs" / "plan-v3.md"


def plan_table_operations() -> set[str]:
    """The v2 operations of slice 39's step table, a `<name>` row expanded to its names."""
    text = PLAN.read_text()
    entry = text[text.index("### 39. Cutover") :]
    entry = entry[: entry.index("\n## ", 1)] if "\n## " in entry else entry
    found: set[str] = set()
    for row in re.findall(r"^  \| (`\{op: .*?) \| ", entry, flags=re.MULTILINE):
        for op in re.findall(r'\{op: "([a-z0-9_.<>]+)"', row):
            if "<name>" in op:
                names = re.findall(r"`(\w+)`", row.partition("one of")[2])
                found |= {op.replace("<name>", name) for name in names}
            else:
                found.add(op)
    return found


def test_each_operation_of_the_plans_table_is_handled() -> None:
    handled = {*ON_ENTITY, *ON_CONNECTION, *SETUP_ACTIONS, *CONFIRMED, "screen.watch"}
    table = plan_table_operations()

    assert len(table) > 40
    assert table == handled


def test_every_mapped_operation_has_a_row_here() -> None:
    # notify.push keeps its id and its arguments; its own test is below.
    assert {op for op, _, _ in ROWS} == {*ON_ENTITY, *ON_CONNECTION, "screen.watch"} - {
        "notify.push"
    }


@pytest.mark.parametrize("op", ["automation.save", "automation.delete"])
def test_an_operation_that_asks_for_confirmation_is_unmapped_and_named(op: str) -> None:
    unmapped = Steps(CONNECTIONS).call(op, {"automation": "automation.evening"})

    assert isinstance(unmapped, Unmapped)
    assert f"v3's {CONFIRMED[op]} asks the person to confirm" in unmapped.reason


@pytest.mark.parametrize(
    ("op", "args"),
    [
        ("k8s.refresh", {}),
        ("k8s.cpu_by_namespace", {"range": "1h"}),
        ("k8s.memory_by_namespace", {"range": "1h"}),
        ("k8s.unhealthy_pods", {}),
        ("k8s.query_prometheus", {"promql": "up"}),
        ("news.refresh", {}),
    ],
)
def test_without_a_connection_argument_the_target_is_the_only_connection(
    op: str, args: dict[str, JsonValue]
) -> None:
    connections = {"cluster": "k8s", "headlines": "news", "tapo": "tapo"}

    call = Steps(connections).call(op, args)

    assert call == Call(target="cluster" if op.startswith("k8s") else "headlines", op=op, args=args)


def test_without_a_connection_argument_two_connections_leave_it_unmapped() -> None:
    steps = Steps({"home": "k8s", "lab": "k8s"})

    assert steps.call("k8s.refresh", {}) == Unmapped(
        "k8s.refresh", "it names no connection, and there are 2 of k8s"
    )


def test_a_push_targets_the_notify_connection() -> None:
    assert Steps(CONNECTIONS).call("notify.push", {"message": "Hi"}) == Call(
        target="notify", op="notify.push", args={"message": "Hi"}
    )


def test_renewing_developer_mode_is_a_setup_action_and_is_dropped() -> None:
    dropped = Steps(CONNECTIONS).call("lgtv.renew_devmode", {"tv": "lgtv.tv"})

    assert isinstance(dropped, Dropped)
    assert "daily job renews Developer Mode" in dropped.reason


def test_an_unknown_operation_is_unmapped() -> None:
    assert Steps(CONNECTIONS).call("hue.blink", {"light": "hue.lamp"}) == Unmapped(
        "hue.blink", "no v3 operation takes its place"
    )


def test_a_step_without_its_entity_argument_is_unmapped() -> None:
    assert Steps(CONNECTIONS).call("tapo.toggle", {}) == Unmapped(
        "tapo.toggle", "its argument 'light' names no entity"
    )
