"""Fails when a package imports or declares a package of a layer it may not depend on
(architecture §3). `make check` runs it before the tests.

    uv run python scripts/check_layers.py
"""

import ast
import json
import re
import sys
import tomllib
from dataclasses import dataclass
from enum import Enum
from pathlib import Path


class Layer(Enum):
    CORE = "core"
    KERNEL = "kernel"
    INTERFACE = "interface"
    PLUGIN = "plugin"
    CLIENT = "client"


# The architecture §3. A package may always import itself.
ALLOWED: dict[Layer, frozenset[Layer]] = {
    Layer.CORE: frozenset(),
    Layer.KERNEL: frozenset({Layer.CORE}),
    Layer.INTERFACE: frozenset({Layer.CORE, Layer.INTERFACE}),
    Layer.PLUGIN: frozenset({Layer.CORE, Layer.INTERFACE}),
    Layer.CLIENT: frozenset({Layer.CORE, Layer.INTERFACE}),
}

# The first pattern that matches a folder gives its layer: the SDK, then the interfaces.
PYTHON_PACKAGES = {
    "packages/sdk": Layer.CORE,
    "apps/hub": Layer.KERNEL,
    "packages/*": Layer.INTERFACE,
    "plugins/*": Layer.PLUGIN,
}

# The first pattern that matches a folder gives its layer: the SDK, then the interface UIs.
TYPESCRIPT_PACKAGES = {
    "packages/ui": Layer.CORE,
    "packages/*": Layer.INTERFACE,
    "plugins/*/ui": Layer.PLUGIN,
    "apps/web": Layer.CLIENT,
    "apps/tv/app": Layer.CLIENT,
}

# A plugin's tests may run a stream source beside the media plugin (§9).
MEDIA_PLUGIN = "shelter_media_plugin"

TYPESCRIPT_SUFFIXES = {".ts", ".tsx", ".js", ".jsx", ".mjs"}
TYPESCRIPT_DEPENDENCIES = ("dependencies", "devDependencies", "peerDependencies")
SKIPPED_DIRECTORIES = {"node_modules", "dist", "__pycache__"}
TYPESCRIPT_IMPORT = re.compile(r"""\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']""")
REQUIREMENT_NAME = re.compile(r"[A-Za-z0-9._-]+")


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
            if not source.is_dir() or any(package.directory == directory for package in packages):
                continue
            # An interface's src/ holds its UI's TypeScript beside its Python package.
            names = frozenset(
                module.name for module in source.iterdir() if (module / "__init__.py").is_file()
            )
            if names:
                packages.append(Package(directory, layer, names))
    return packages


def typescript_packages(root: Path) -> list[Package]:
    packages: list[Package] = []
    for pattern, layer in TYPESCRIPT_PACKAGES.items():
        for directory in sorted(root.glob(pattern)):
            manifest = directory / "package.json"
            if manifest.is_file() and all(package.directory != directory for package in packages):
                name = str(json.loads(manifest.read_text())["name"])
                packages.append(Package(directory, layer, frozenset({name})))
    return packages


def files(directory: Path, suffixes: set[str]) -> list[Path]:
    return sorted(
        path
        for path in directory.rglob("*")
        if path.suffix in suffixes
        and path.is_file()  # Playwright's baselines sit in a folder named after their spec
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


def module_name(requirement: str) -> str:
    match = REQUIREMENT_NAME.match(requirement)
    name = match.group() if match else requirement
    return name.lower().replace("-", "_").replace(".", "_")


def python_requirements(manifest: Path) -> tuple[set[str], set[str]]:
    """The modules a pyproject.toml declares: for the package, and for its test groups."""
    data = tomllib.loads(manifest.read_text())
    project: dict[str, list[str]] = data.get("project", {})
    groups: dict[str, list[object]] = data.get("dependency-groups", {})
    runtime = {module_name(requirement) for requirement in project.get("dependencies", [])}
    development = {
        module_name(requirement)
        for group in groups.values()
        for requirement in group
        if isinstance(requirement, str)
    }
    return runtime, development


def typescript_imports(path: Path) -> set[str]:
    names: set[str] = set()
    for specifier in TYPESCRIPT_IMPORT.findall(path.read_text()):
        segments = specifier.split("/")
        names.add("/".join(segments[:2]) if specifier.startswith("@") else segments[0])
    return names


def typescript_requirements(manifest: Path) -> set[str]:
    data = json.loads(manifest.read_text())
    return {name for field in TYPESCRIPT_DEPENDENCIES for name in data.get(field, {})}


def check(
    root: Path,
    package: Package,
    path: Path,
    imported: set[str],
    owners: dict[str, Package],
    *,
    tests: bool = False,
) -> list[Violation]:
    allowed = ALLOWED[package.layer]
    # A plugin's or an interface's tests run it in a real kernel (§9).
    if tests and package.layer in (Layer.PLUGIN, Layer.INTERFACE):
        allowed = allowed | {Layer.KERNEL}
    if tests and package.layer == Layer.PLUGIN:
        imported = imported - {MEDIA_PLUGIN}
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
        manifest = package.directory / "pyproject.toml"
        if manifest.is_file():
            runtime, development = python_requirements(manifest)
            violations += check(root, package, manifest, runtime, owners)
            violations += check(root, package, manifest, development, owners, tests=True)
        for path in files(package.directory / "src", {".py"}):
            violations += check(root, package, path, python_imports(path), owners)
        for path in files(package.directory / "tests", {".py"}):
            violations += check(root, package, path, python_imports(path), owners, tests=True)

    packages = typescript_packages(root)
    owners = {name: package for package in packages for name in package.names}
    for package in packages:
        manifest = package.directory / "package.json"
        violations += check(root, package, manifest, typescript_requirements(manifest), owners)
        for path in files(package.directory, TYPESCRIPT_SUFFIXES):
            violations += check(root, package, path, typescript_imports(path), owners)

    return violations


def main(root: Path) -> int:
    violations = forbidden_imports(root)
    for violation in violations:
        print(f"{violation.file}: imports {violation.imported}", file=sys.stderr)
    if violations:
        return 1
    print("Layer check: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(__file__).resolve().parent.parent))
