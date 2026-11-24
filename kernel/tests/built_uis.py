"""Plugin UI folders as the SDK's Vite preset leaves them after a build, for tests."""

import json
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from shelter.uis import SDK_MAJOR
from shelter_core import Plugin


def build_ui(
    ui: Path,
    *,
    sdk: int = SDK_MAJOR,
    entry: str = "index-1a2b.js",
    pages: Sequence[Mapping[str, object]] = (),
) -> Path:
    dist = ui / "dist"
    dist.mkdir(parents=True)
    (dist / "index-1a2b.js").write_text("export default () => null")
    (dist / "chunk-3c4d.js").write_text("export const x = 1")
    (dist / "index-5e6f.css").write_text(".card{}")
    manifest = {"entry": entry, "css": ["index-5e6f.css"], "sdk": sdk, "pages": list(pages)}
    (dist / "manifest.json").write_text(json.dumps(manifest))
    return ui


def broken_manifest(ui: Path) -> None:
    (ui / "dist").mkdir(parents=True)
    (ui / "dist" / "manifest.json").write_text("{")


def at(ui: Path, plugin: str = "notes") -> Callable[[Plugin], Path | None]:
    """A UI locator that finds `ui` for `plugin` only."""
    return lambda found: ui if found.id == plugin else None
