"""Plugin UIs: found next to a plugin's code, listed with its connections, served by the hub."""

import importlib.util
import json
import sys
import sysconfig
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest
from live import NOTES, receive_until, serve, synced
from shelter import screen
from shelter.uis import SDK_MAJOR, find_ui
from shelter_core import Plugin


def build_ui(ui: Path, *, sdk: int = SDK_MAJOR, entry: str = "index-1a2b.js") -> Path:
    """A plugin's `ui/` folder as the SDK's Vite preset leaves it after a build."""
    dist = ui / "dist"
    dist.mkdir(parents=True)
    (dist / "index-1a2b.js").write_text("export default () => null")
    (dist / "chunk-3c4d.js").write_text("export const x = 1")
    (dist / "index-5e6f.css").write_text(".card{}")
    manifest = {"entry": entry, "css": ["index-5e6f.css"], "sdk": sdk}
    (dist / "manifest.json").write_text(json.dumps(manifest))
    return ui


def broken_manifest(ui: Path) -> None:
    (ui / "dist").mkdir(parents=True)
    (ui / "dist" / "manifest.json").write_text("{")


def at(ui: Path) -> Callable[[Plugin], Path | None]:
    return lambda plugin: ui if plugin.id == "notes" else None


async def test_a_plugin_s_ui_is_listed_with_its_connections(tmp_path: Path) -> None:
    ui = build_ui(tmp_path / "notes-ui")
    async with serve(tmp_path, [NOTES], locate_ui=at(ui)) as running:
        ws, sync = await synced(running, "guest")
        async with ws:
            (notes,) = sync["connections"]
            assert notes["ui"] == {
                "entry": "/plugins/notes/ui/index-1a2b.js",
                "css": ["/plugins/notes/ui/index-5e6f.css"],
            }
            assert notes["health"]["level"] == "ok"

        owner, _ = await synced(running)
        async with owner:
            await running.hub.connections.set_enabled("notes", False)
            stopped = (await receive_until(owner, "connection", id="notes"))[-1]
            assert stopped["connection"]["ui"] == notes["ui"]


async def test_a_plugin_without_a_built_ui_has_none(tmp_path: Path) -> None:
    (tmp_path / "notes-ui" / "src").mkdir(parents=True)
    async with serve(tmp_path, [NOTES], locate_ui=at(tmp_path / "notes-ui")) as running:
        ws, sync = await synced(running)
        async with ws:
            (notes,) = sync["connections"]
            assert notes["ui"] is None
            assert notes["health"] == {"level": "ok", "problem": None}


BROKEN: list[tuple[Callable[[Path], object], str]] = [
    (lambda ui: build_ui(ui, sdk=SDK_MAJOR - 1), "built for SDK v1"),
    (lambda ui: build_ui(ui, entry="gone-0000.js"), "missing 'gone-0000.js'"),
    (lambda ui: build_ui(ui, entry="../secret.js"), "missing '../secret.js'"),
    (broken_manifest, "manifest is broken"),
]


@pytest.mark.parametrize(("build", "problem"), BROKEN)
async def test_a_broken_ui_is_not_served_and_shows_in_health(
    tmp_path: Path, build: Callable[[Path], object], problem: str
) -> None:
    ui = tmp_path / "notes-ui"
    build(ui)
    async with serve(tmp_path, [NOTES], locate_ui=at(ui)) as running:
        ws, sync = await synced(running)
        async with ws:
            (notes,) = sync["connections"]
            assert notes["ui"] is None
            assert notes["health"]["level"] == "degraded"
            assert problem in notes["health"]["problem"]
        guest, sync = await synced(running, "guest")
        async with guest:
            assert sync["connections"][0]["health"] == {"level": "degraded", "problem": None}
        async with httpx.AsyncClient(base_url=running.base) as http:
            assert (await http.get("/plugins/notes/ui/index-1a2b.js")).status_code == 404


async def test_a_ui_s_files_are_served_and_cached_for_good(tmp_path: Path) -> None:
    ui = build_ui(tmp_path / "notes-ui")
    async with (
        serve(tmp_path, [NOTES], locate_ui=at(ui)) as running,
        httpx.AsyncClient(base_url=running.base) as http,
    ):
        entry = await http.get("/plugins/notes/ui/index-1a2b.js")
        assert entry.text == "export default () => null"
        assert entry.headers["content-type"].startswith("text/javascript")
        assert "immutable" in entry.headers["cache-control"]
        chunk = await http.get("/plugins/notes/ui/chunk-3c4d.js")
        assert chunk.status_code == 200
        css = await http.get("/plugins/notes/ui/index-5e6f.css")
        assert css.headers["content-type"].startswith("text/css")
        for path in (
            "/plugins/notes/ui/manifest.json",
            "/plugins/notes/ui/.hidden",
            "/plugins/notes/ui/..%2Fdist%2Findex-1a2b.js",
            "/plugins/notes/ui/nothing.js",
            "/plugins/other/ui/index-1a2b.js",
        ):
            assert (await http.get(path)).status_code == 404, path


def load_demo(package: Path, monkeypatch: pytest.MonkeyPatch) -> Plugin:
    """Import the plugin package written at `package`."""
    package.mkdir(parents=True)
    (package / "__init__.py").write_text(
        "from shelter_core import Connection, Plugin, Settings\n"
        "class Demo(Connection[Settings]):\n"
        "    async def start(self) -> None: ...\n"
        "PLUGIN = Plugin('demo', 'Demo', Demo)\n"
    )
    spec = importlib.util.spec_from_file_location("shelter_demo", package / "__init__.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, "shelter_demo", module)
    spec.loader.exec_module(module)
    plugin = module.PLUGIN
    assert isinstance(plugin, Plugin)
    return plugin


def test_a_plugin_s_ui_is_found_beside_its_code_up_to_its_project(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = tmp_path / "plugins" / "demo"
    (project / "ui").mkdir(parents=True)
    (project / "pyproject.toml").write_text("[project]\nname = 'shelter-demo'\n")
    plugin = load_demo(project / "src" / "shelter_demo", monkeypatch)
    assert find_ui(plugin) == project / "ui"


def test_the_screen_plugin_s_ui_sits_in_its_package() -> None:
    assert find_ui(screen.PLUGIN) == Path(screen.__file__).parent / "ui"


def test_the_search_stops_at_the_plugin_s_project(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "ui").mkdir()  # above the project: not this plugin's
    project = tmp_path / "demo"
    project.mkdir()
    (project / "pyproject.toml").write_text("[project]\nname = 'shelter-demo'\n")
    plugin = load_demo(project / "src" / "shelter_demo", monkeypatch)
    assert find_ui(plugin) is None


async def test_an_unreadable_ui_shows_in_health_and_the_hub_still_starts(tmp_path: Path) -> None:
    def unreadable(plugin: Plugin) -> Path:
        raise PermissionError(13, "Permission denied", "/srv/notes/ui")

    async with serve(tmp_path, [NOTES], locate_ui=unreadable) as running:
        ws, sync = await synced(running)
        async with ws:
            (notes,) = sync["connections"]
            assert notes["ui"] is None
            assert notes["health"]["level"] == "degraded"
            assert "cannot be read" in notes["health"]["problem"]


async def test_a_stopped_connection_still_names_its_broken_ui(tmp_path: Path) -> None:
    ui = build_ui(tmp_path / "notes-ui", sdk=SDK_MAJOR - 1)
    async with serve(tmp_path, [NOTES], locate_ui=at(ui)) as running:
        await running.hub.connections.set_enabled("notes", False)
        ws, sync = await synced(running)
        async with ws:
            health = sync["connections"][0]["health"]
            assert health["level"] == "error"
            assert "built for SDK v1" in health["problem"]


def test_an_installed_plugin_s_search_stops_at_site_packages(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    site = tmp_path / "lib" / "site-packages"
    (tmp_path / "lib" / "ui").mkdir(parents=True)  # not this plugin's
    site.mkdir()
    paths = {"purelib": str(site), "platlib": str(site)}
    monkeypatch.setattr(sysconfig, "get_paths", lambda: paths)
    plugin = load_demo(site / "shelter_demo", monkeypatch)
    assert find_ui(plugin) is None
