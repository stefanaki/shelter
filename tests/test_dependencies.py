import ast
import json
import re
from dataclasses import dataclass
from enum import Enum
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent


class Layer(Enum):
    CORE = "core"
    KERNEL = "kernel"
    INTERFACE = "interface"
    PLUGIN = "plugin"


# The architecture §3: plugins → interfaces → core, the kernel → core, nothing → a plugin.
# A package may always import itself.
ALLOWED: dict[Layer, frozenset[Layer]] = {
    Layer.CORE: frozenset(),
    Layer.KERNEL: frozenset({Layer.CORE}),
    Layer.INTERFACE: frozenset({Layer.CORE, Layer.INTERFACE}),
    Layer.PLUGIN: frozenset({Layer.CORE, Layer.INTERFACE}),
}

PYTHON_PACKAGES = {
    "core": Layer.CORE,
    "kernel": Layer.KERNEL,
    "interfaces/*": Layer.INTERFACE,
    "plugins/*": Layer.PLUGIN,
}

# The shell and the TV app are not in a layer: they may use any UI package.
TYPESCRIPT_PACKAGES = {
    "web/sdk": Layer.CORE,
    "interfaces/*/ui": Layer.INTERFACE,
    "plugins/*/ui": Layer.PLUGIN,
}

TYPESCRIPT_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs"}
SKIPPED_DIRECTORIES = {"node_modules", "dist", "__pycache__"}
TYPESCRIPT_IMPORT = re.compile(r"""\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']""")


@dataclass(frozen=True, slots=True)
class Package:
    directory: Path
    layer: Layer
    names: frozenset[str]


@dataclass(frozen=True, slots=True)
class Violation:
    file: str
    imported: str


def python_packages(root: Path) -> list[Package]:
    packages: list[Package] = []
    for pattern, layer in PYTHON_PACKAGES.items():
        for directory in sorted(root.glob(pattern)):
            source = directory / "src"
            if source.is_dir():
                names = frozenset(module.stem for module in source.iterdir())
                packages.append(Package(directory, layer, names))
    return packages


def typescript_packages(root: Path) -> list[Package]:
    packages: list[Package] = []
    for pattern, layer in TYPESCRIPT_PACKAGES.items():
        for directory in sorted(root.glob(pattern)):
            manifest = directory / "package.json"
            if manifest.is_file():
                name = str(json.loads(manifest.read_text())["name"])
                packages.append(Package(directory, layer, frozenset({name})))
    return packages


def files(directory: Path, suffixes: set[str]) -> list[Path]:
    return sorted(
        path
        for path in directory.rglob("*")
        if path.suffix in suffixes
        and not SKIPPED_DIRECTORIES.intersection(path.relative_to(directory).parts)
    )


def python_imports(path: Path) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(), filename=str(path))):
        if isinstance(node, ast.Import):
            names.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module is not None:
            names.add(node.module.split(".")[0])
    return names


def typescript_imports(path: Path) -> set[str]:
    names: set[str] = set()
    for specifier in TYPESCRIPT_IMPORT.findall(path.read_text()):
        segments = specifier.split("/")
        names.add("/".join(segments[:2]) if specifier.startswith("@") else segments[0])
    return names


def check(
    root: Path, package: Package, path: Path, imported: set[str], owners: dict[str, Package]
) -> list[Violation]:
    allowed = ALLOWED[package.layer]
    # A plugin's or an interface's tests run it in a real kernel (§9).
    if path.relative_to(package.directory).parts[0] == "tests":
        allowed = allowed | {Layer.KERNEL}
    return [
        Violation(path.relative_to(root).as_posix(), name)
        for name in sorted(imported)
        if name in owners and owners[name] != package and owners[name].layer not in allowed
    ]


def forbidden_imports(root: Path) -> list[Violation]:
    violations: list[Violation] = []

    packages = python_packages(root)
    owners = {name: package for package in packages for name in package.names}
    for package in packages:
        for part in ("src", "tests"):
            for path in files(package.directory / part, {".py"}):
                violations += check(root, package, path, python_imports(path), owners)

    packages = typescript_packages(root)
    owners = {name: package for package in packages for name in package.names}
    for package in packages:
        for path in files(package.directory, TYPESCRIPT_SUFFIXES):
            violations += check(root, package, path, typescript_imports(path), owners)

    return violations


def test_the_repository_has_no_forbidden_import() -> None:
    assert forbidden_imports(REPO) == []


def test_the_scan_finds_core_and_the_kernel() -> None:
    layers = {package.layer for package in python_packages(REPO)}
    assert {Layer.CORE, Layer.KERNEL} <= layers


@pytest.fixture
def tree(tmp_path: Path) -> Path:
    for path, text in {
        "core/src/shelter_core/__init__.py": "",
        "kernel/src/shelter/__init__.py": "",
        "interfaces/media/src/shelter_media/__init__.py": "",
        "interfaces/clock/src/shelter_clock/__init__.py": "",
        "plugins/tapo/src/shelter_tapo/__init__.py": "",
        "plugins/lgtv/src/shelter_lgtv/__init__.py": "",
        "web/sdk/package.json": '{"name": "@shelter/sdk"}',
        "interfaces/media/ui/package.json": '{"name": "@shelter/media"}',
        "plugins/tapo/ui/package.json": '{"name": "@shelter-plugin/tapo-ui"}',
        "plugins/lgtv/ui/package.json": '{"name": "@shelter-plugin/lgtv-ui"}',
    }.items():
        write(tmp_path, path, text)
    return tmp_path


def write(root: Path, path: str, text: str) -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text)


@pytest.mark.parametrize(
    ("path", "text", "imported"),
    [
        ("kernel/src/shelter/run.py", "import shelter_tapo.lights\n", "shelter_tapo"),
        ("kernel/src/shelter/run.py", "from shelter_media import Player\n", "shelter_media"),
        ("kernel/tests/test_run.py", "from shelter_tapo import Lights\n", "shelter_tapo"),
        ("plugins/tapo/src/shelter_tapo/bulb.py", "from shelter_lgtv import Tv\n", "shelter_lgtv"),
        ("plugins/tapo/src/shelter_tapo/bulb.py", "from shelter.app import Hub\n", "shelter"),
        ("plugins/tapo/tests/test_lights.py", "import shelter_lgtv\n", "shelter_lgtv"),
        ("interfaces/media/src/shelter_media/tv.py", "import shelter_lgtv\n", "shelter_lgtv"),
        ("interfaces/media/src/shelter_media/tv.py", "import shelter\n", "shelter"),
        ("core/src/shelter_core/entity.py", "from shelter_media import Player\n", "shelter_media"),
        ("web/sdk/src/player.ts", 'import { Player } from "@shelter/media";\n', "@shelter/media"),
        ("web/sdk/src/lazy.ts", 'await import("@shelter/media/player");\n', "@shelter/media"),
        ("web/sdk/src/side.ts", 'import "@shelter/media";\n', "@shelter/media"),
        (
            "plugins/tapo/ui/src/card.tsx",
            'export { TvCard } from "@shelter-plugin/lgtv-ui";\n',
            "@shelter-plugin/lgtv-ui",
        ),
    ],
)
def test_a_forbidden_import_is_found(tree: Path, path: str, text: str, imported: str) -> None:
    write(tree, path, text)

    assert forbidden_imports(tree) == [Violation(path, imported)]


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("kernel/src/shelter/run.py", "from shelter_core import Plugin\nimport httpx\n"),
        (
            "plugins/tapo/src/shelter_tapo/bulb.py",
            "from shelter_core import Entity\n"
            "from shelter_media import Player\n"
            "from . import api\n",
        ),
        ("plugins/tapo/tests/test_lights.py", "from shelter.app import Hub\n"),
        ("interfaces/media/src/shelter_media/clock.py", "from shelter_clock import Time\n"),
        ("interfaces/media/ui/src/index.ts", 'import { call } from "@shelter/sdk";\n'),
        ("plugins/tapo/ui/src/card.tsx", 'import { Player } from "@shelter/media";\n'),
        ("plugins/tapo/ui/src/index.ts", 'import { Card } from "./card";\nimport "react";\n'),
    ],
)
def test_an_allowed_import_passes(tree: Path, path: str, text: str) -> None:
    write(tree, path, text)

    assert forbidden_imports(tree) == []
