"""v2's plugin sections of `config.toml`, read raw into the settings of the connections the
import adds (V10)."""

import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import ConfigError, summarize

type Table = dict[str, JsonValue]

SECTIONS = ("llm", "agent", "automation", "streams", "screen", "notify")


@dataclass(frozen=True, slots=True)
class FromSections:
    """A connection of `plugin` under the id `plugin`, as v2 ran it."""

    plugin: str
    enabled: bool
    settings: Table


def read_sections(path: Path) -> dict[str, Table]:
    """v2's sections in `path`; none when it does not exist."""
    try:
        if not path.exists():
            return {}
        data = tomllib.loads(path.read_text())
    except OSError as err:
        raise ConfigError(f"{path}: {err.strerror or err}") from None
    except tomllib.TOMLDecodeError as err:
        raise ConfigError(f"{path}: invalid TOML: {err}") from None
    found = {name: data[name] for name in SECTIONS if name in data}
    try:
        return TypeAdapter(dict[str, Table]).validate_python(found)
    except ValidationError as err:
        raise ConfigError(f"{path}: {summarize(err, 'the file')}") from None


def connections(sections: Mapping[str, Table]) -> list[FromSections]:
    llm = sections.get("llm", {})
    agent = dict(sections.get("agent", {}))
    # v2's `[agent] enabled` is the connection's own enabled state (V14).
    enabled = agent.pop("enabled", True)
    if not isinstance(enabled, bool):
        raise ConfigError("config.toml [agent] enabled: give true or false")
    screen = dict(sections.get("screen", {}))
    if "allow_any" in screen:
        screen["allow_any_screen"] = screen.pop("allow_any")
    return [
        FromSections("agent", enabled, {**llm, **agent}),
        FromSections("media", True, {**sections.get("streams", {}), **screen}),
        FromSections("automation", True, dict(sections.get("automation", {}))),
        FromSections("notify", True, dict(sections.get("notify", {}))),
    ]
