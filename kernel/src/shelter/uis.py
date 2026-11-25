"""Plugin UIs (V15): the built module each plugin ships to draw its entities and pages.

A plugin's UI is the `ui/` folder beside its code. The SDK's Vite preset builds it into
`ui/dist/` with a `manifest.json`: the entry file, its CSS, the SDK major it was built for and
its pages. The hub reads the manifest when it starts, serves the files under
`/plugins/<plugin>/ui/` and names them in each of the plugin's connections. A UI built for
another SDK major, or a broken one, is not served; the connections' health says why.
"""

import json
import logging
import site
import sys
import sysconfig
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict
from shelter_core import LocalText, NotFound, Plugin, Role

from shelter.validation import explain
from shelter.wire import PageOut, UiOut

log = logging.getLogger(__name__)

# The plugin UI SDK the shell serves at /sdk/v3/; `SDK_MAJOR` in packages/ui/shared-modules.ts.
SDK_MAJOR = 3
MANIFEST = "manifest.json"

type UiLocator = Callable[[Plugin], Path | None]


class UiPage(BaseModel):
    """A page of a plugin's UI, as its manifest lists it. `title` is one string or one per
    locale; `icon` a Phosphor icon's name in kebab-case."""

    model_config = ConfigDict(frozen=True)

    id: str
    title: LocalText
    icon: str | None = None
    guests: bool = False


class _Manifest(BaseModel):
    entry: str
    css: list[str] = []
    sdk: int
    pages: list[UiPage] = []


@dataclass(frozen=True, slots=True)
class PluginUi:
    """A plugin's built UI as the hub serves it, or why it does not."""

    plugin: str
    dist: Path
    entry: str | None = None
    css: tuple[str, ...] = ()
    pages: tuple[UiPage, ...] = ()
    problem: str | None = None

    def served(self, role: Role) -> UiOut | None:
        """A guest gets only the pages for guests."""
        if self.entry is None:
            return None
        base = f"/plugins/{self.plugin}/ui"
        return UiOut(
            entry=f"{base}/{self.entry}",
            css=[f"{base}/{name}" for name in self.css],
            pages=[
                PageOut(id=page.id, title=page.title, icon=page.icon, guests=page.guests)
                for page in self.pages
                if role == "owner" or page.guests
            ],
        )


def find_ui(plugin: Plugin) -> Path | None:
    """The `ui/` folder in the directory of the plugin's module or above it, up to the
    project that holds it (the first directory with a `pyproject.toml`), never into
    site-packages."""
    file = getattr(sys.modules.get(plugin.connection.__module__), "__file__", None)
    if file is None:
        return None
    installed = _install_dirs()
    for directory in Path(file).resolve().parents:
        if directory in installed:
            return None
        if (directory / "ui").is_dir():
            return directory / "ui"
        if (directory / "pyproject.toml").is_file():
            return None
    return None


def plugin_project(plugin: Plugin) -> Path | None:
    """The project that holds the plugin's module (the first directory above it with a
    `pyproject.toml`), never in site-packages."""
    file = getattr(sys.modules.get(plugin.connection.__module__), "__file__", None)
    if file is None:
        return None
    installed = _install_dirs()
    for directory in Path(file).resolve().parents:
        if directory in installed:
            return None
        if (directory / "pyproject.toml").is_file():
            return directory
    return None


def _install_dirs() -> set[Path]:
    # A plugin installed as a wheel has no project; site-packages bounds its search.
    paths = sysconfig.get_paths()
    found = [paths["purelib"], paths["platlib"], *site.getsitepackages()]
    found.append(site.getusersitepackages())
    return {Path(path).resolve() for path in found}


def read_ui(plugin: str, dist: Path) -> PluginUi:
    manifest = dist / MANIFEST
    if not manifest.is_file():
        return PluginUi(plugin, dist)
    try:
        read = _Manifest.model_validate(json.loads(manifest.read_text(encoding="utf-8")))
    except (OSError, ValueError) as err:
        problem = f"its UI manifest is broken: {explain(err, MANIFEST)}"
        return PluginUi(plugin, dist, problem=problem)
    if read.sdk != SDK_MAJOR:
        return PluginUi(
            plugin,
            dist,
            problem=f"its UI was built for SDK v{read.sdk}, this hub serves v{SDK_MAJOR}: "
            "update the plugin or the hub",
        )
    for name in (read.entry, *read.css):
        if not _servable(dist, name):
            return PluginUi(plugin, dist, problem=f"its UI is missing {name!r}")
    return PluginUi(plugin, dist, read.entry, tuple(read.css), tuple(read.pages))


class PluginUis:
    """The UIs of the installed plugins, by plugin id. Empty until `load`."""

    def __init__(self, plugins: Sequence[Plugin], locate: UiLocator = find_ui) -> None:
        self._plugins = plugins
        self._locate = locate
        self._uis: dict[str, PluginUi] = {}

    def load(self) -> None:
        """Reads the files: run it in a thread."""
        uis: dict[str, PluginUi] = {}
        for plugin in self._plugins:
            try:
                ui = self._read(plugin)
            except OSError as err:
                # One plugin's unreadable bundle must not keep the hub from starting.
                ui = PluginUi(plugin.id, Path(), problem=f"its UI cannot be read: {err}")
            if ui is None:
                continue
            if ui.problem:
                log.warning("plugin %s: %s", plugin.id, ui.problem)
            uis[plugin.id] = ui
        self._uis = uis

    def _read(self, plugin: Plugin) -> PluginUi | None:
        folder = self._locate(plugin)
        if folder is None:
            return None
        ui = read_ui(plugin.id, folder / "dist")
        if ui.entry is None and ui.problem is None and (folder / "src").is_dir():
            log.warning("plugin %s: its UI is not built (make build)", plugin.id)
        return ui

    def served(self, plugin: str, role: Role) -> UiOut | None:
        ui = self._uis.get(plugin)
        return ui.served(role) if ui else None

    def problem(self, plugin: str) -> str | None:
        ui = self._uis.get(plugin)
        return ui.problem if ui else None

    def file(self, plugin: str, name: str) -> Path:
        """A file of a served UI: its entry, its CSS, or a chunk the entry imports."""
        ui = self._uis.get(plugin)
        if ui is None or ui.entry is None or name == MANIFEST or not _servable(ui.dist, name):
            raise NotFound(f"no UI file {plugin}/{name}")
        return ui.dist / name


def _servable(dist: Path, name: str) -> bool:
    plain = bool(name) and "/" not in name and "\\" not in name and not name.startswith(".")
    return plain and (dist / name).is_file()
