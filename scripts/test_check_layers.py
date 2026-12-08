from pathlib import Path

import pytest
from check_layers import Layer, Violation, forbidden_imports, main, python_packages

REPO = Path(__file__).resolve().parent.parent


def test_the_scan_finds_core_and_the_hub() -> None:
    layers = {package.layer for package in python_packages(REPO)}
    assert {Layer.CORE, Layer.HUB} <= layers


@pytest.fixture
def tree(tmp_path: Path) -> Path:
    for path, text in {
        "packages/sdk/src/shelter_core/__init__.py": "",
        "apps/hub/src/shelter/__init__.py": "",
        "packages/media/src/shelter_media/__init__.py": "",
        "packages/clock/src/shelter_clock/__init__.py": "",
        "plugins/tapo/src/shelter_tapo/__init__.py": "",
        "plugins/lgtv/src/shelter_lgtv/__init__.py": "",
        "plugins/media/src/shelter_media_plugin/__init__.py": "",
        "packages/ui/package.json": '{"name": "@shelter/sdk"}',
        "packages/media/ui/package.json": '{"name": "@shelter/media"}',
        "packages/media/ui/src/index.ts": "",
        "plugins/tapo/ui/package.json": '{"name": "@shelter-plugin/tapo-ui"}',
        "plugins/lgtv/ui/package.json": '{"name": "@shelter-plugin/lgtv-ui"}',
        "apps/web/package.json": '{"name": "shelter-web"}',
        "apps/tv/app/package.json": '{"name": "shelter-tv"}',
    }.items():
        write(tmp_path, path, text)
    return tmp_path


def test_a_package_has_one_layer_and_only_its_python_packages(tree: Path) -> None:
    packages = {
        package.directory.relative_to(tree).as_posix(): package for package in python_packages(tree)
    }
    found = [package.directory for package in python_packages(tree)]

    assert len(found) == len(set(found))
    assert packages["packages/sdk"].layer == Layer.CORE
    assert packages["packages/media"].layer == Layer.INTERFACE
    assert packages["packages/media"].names == {"shelter_media"}


def write(root: Path, path: str, text: str) -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text)


@pytest.mark.parametrize(
    ("path", "text", "imported"),
    [
        ("apps/hub/src/shelter/run.py", "import shelter_tapo.lights\n", "shelter_tapo"),
        ("apps/hub/src/shelter/run.py", "from shelter_media import Player\n", "shelter_media"),
        ("apps/hub/tests/test_run.py", "from shelter_tapo import Lights\n", "shelter_tapo"),
        ("plugins/tapo/src/shelter_tapo/bulb.py", "from shelter_lgtv import Tv\n", "shelter_lgtv"),
        ("plugins/tapo/src/shelter_tapo/bulb.py", "from shelter.app import Hub\n", "shelter"),
        ("plugins/tapo/tests/test_lights.py", "import shelter_lgtv\n", "shelter_lgtv"),
        (
            "plugins/tapo/src/shelter_tapo/bulb.py",
            "from shelter_media_plugin import live\n",
            "shelter_media_plugin",
        ),
        (
            "apps/hub/tests/test_run.py",
            "from shelter_media_plugin import live\n",
            "shelter_media_plugin",
        ),
        (
            "plugins/tapo/pyproject.toml",
            '[project]\nname = "shelter-tapo"\ndependencies = ["shelter-media-plugin"]\n',
            "shelter_media_plugin",
        ),
        ("packages/media/src/shelter_media/tv.py", "import shelter_lgtv\n", "shelter_lgtv"),
        ("packages/media/src/shelter_media/tv.py", "import shelter\n", "shelter"),
        (
            "packages/sdk/src/shelter_core/entity.py",
            "from shelter_media import Player\n",
            "shelter_media",
        ),
        (
            "packages/ui/src/player.ts",
            'import { Player } from "@shelter/media";\n',
            "@shelter/media",
        ),
        ("packages/ui/src/lazy.ts", 'await import("@shelter/media/player");\n', "@shelter/media"),
        ("packages/ui/src/side.ts", 'import "@shelter/media";\n', "@shelter/media"),
        (
            "plugins/tapo/ui/src/card.tsx",
            'export { TvCard } from "@shelter-plugin/lgtv-ui";\n',
            "@shelter-plugin/lgtv-ui",
        ),
        ("packages/sdk/tests/test_entity.py", "from shelter.app import Hub\n", "shelter"),
        (
            "apps/web/src/dashboard.tsx",
            'import { TapoCard } from "@shelter-plugin/tapo-ui";\n',
            "@shelter-plugin/tapo-ui",
        ),
        (
            "apps/tv/app/src/screen.ts",
            'import { TvCard } from "@shelter-plugin/lgtv-ui";\n',
            "@shelter-plugin/lgtv-ui",
        ),
        (
            "plugins/tapo/pyproject.toml",
            '[project]\nname = "shelter-tapo"\ndependencies = ["shelter-lgtv>=0.1"]\n',
            "shelter_lgtv",
        ),
        (
            "apps/hub/pyproject.toml",
            '[project]\nname = "shelter"\n\n[dependency-groups]\ndev = ["shelter-tapo"]\n',
            "shelter_tapo",
        ),
        (
            "packages/ui/package.json",
            '{"name": "@shelter/sdk", "dependencies": {"@shelter/media": "*"}}',
            "@shelter/media",
        ),
    ],
)
def test_a_forbidden_import_is_found(tree: Path, path: str, text: str, imported: str) -> None:
    write(tree, path, text)

    assert forbidden_imports(tree) == [Violation(path, imported)]


@pytest.mark.parametrize(
    ("path", "text"),
    [
        ("apps/hub/src/shelter/run.py", "from shelter_core import Plugin\nimport httpx\n"),
        (
            "plugins/tapo/src/shelter_tapo/bulb.py",
            "from shelter_core import Entity\n"
            "from shelter_media import Player\n"
            "from . import api\n",
        ),
        ("plugins/tapo/tests/test_lights.py", "from shelter.app import Hub\n"),
        # A plugin's tests may run its stream sources beside the media plugin.
        ("plugins/tapo/tests/test_lights.py", "from shelter_media_plugin.engine import Engine\n"),
        (
            "plugins/tapo/pyproject.toml",
            '[project]\nname = "shelter-tapo"\n'
            '\n[dependency-groups]\ndev = ["shelter-media-plugin"]\n',
        ),
        ("packages/media/src/shelter_media/clock.py", "from shelter_clock import Time\n"),
        ("packages/media/ui/src/index.ts", 'import { call } from "@shelter/sdk";\n'),
        ("plugins/tapo/ui/src/card.tsx", 'import { Player } from "@shelter/media";\n'),
        ("plugins/tapo/ui/src/index.ts", 'import { Card } from "./card";\nimport "react";\n'),
        (
            "apps/web/src/player.tsx",
            'import { call } from "@shelter/sdk";\nimport { Player } from "@shelter/media";\n',
        ),
        (
            "plugins/tapo/pyproject.toml",
            '[project]\nname = "shelter-tapo"\n'
            'dependencies = ["shelter-core", "python-kasa>=0.12"]\n'
            '\n[dependency-groups]\ndev = ["shelter"]\n',
        ),
        (
            "plugins/tapo/ui/package.json",
            '{"name": "@shelter-plugin/tapo-ui", "dependencies": {"@shelter/sdk": "*"}}',
        ),
    ],
)
def test_an_allowed_import_passes(tree: Path, path: str, text: str) -> None:
    write(tree, path, text)

    assert forbidden_imports(tree) == []


def test_the_check_prints_a_violation_and_fails(
    tree: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    write(tree, "apps/hub/src/shelter/run.py", "import shelter_tapo\n")

    assert main(tree) == 1
    assert capsys.readouterr().err == "apps/hub/src/shelter/run.py: imports shelter_tapo\n"


def test_the_check_passes_a_clean_tree(tree: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(tree) == 0
    assert capsys.readouterr().out == "Layer check: OK\n"
