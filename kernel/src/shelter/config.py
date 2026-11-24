"""Machine settings from `config.toml`, written only by the person, and where files live
(§5.7). Connections' settings are in the database (V10)."""

import stat
import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from shelter_core import ConfigError, Locale


@dataclass(frozen=True, slots=True)
class Paths:
    config_dir: Path
    data_dir: Path
    # Files that live only while the hub runs: the admin socket.
    runtime_dir: Path

    @classmethod
    def from_env(cls, env: Mapping[str, str], home: Path) -> "Paths":
        """XDG directories under `shelter/`; `SHELTER_CONFIG_DIR`, `SHELTER_DATA_DIR` and
        `SHELTER_RUNTIME_DIR` override them. Without `XDG_RUNTIME_DIR` the runtime directory
        is `run/` in the data directory."""
        config = Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "shelter"
        data = Path(
            env.get("SHELTER_DATA_DIR")
            or Path(env.get("XDG_DATA_HOME") or home / ".local" / "share") / "shelter"
        )
        xdg_runtime = env.get("XDG_RUNTIME_DIR")
        runtime = Path(xdg_runtime) / "shelter" if xdg_runtime else data / "run"
        return cls(
            config_dir=Path(env.get("SHELTER_CONFIG_DIR") or config),
            data_dir=data,
            runtime_dir=Path(env.get("SHELTER_RUNTIME_DIR") or runtime),
        )

    @property
    def config_file(self) -> Path:
        return self.config_dir / "config.toml"

    @property
    def database(self) -> Path:
        return self.data_dir / "shelter.db"

    @property
    def admin_socket(self) -> Path:
        return self.runtime_dir / "admin.sock"


class _Section(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class HubSettings(_Section):
    host: str = "0.0.0.0"
    port: int = Field(default=8080, ge=1, le=65535)
    locale: Locale = "en"
    # How a link from outside the home reaches the hub (e.g. the tailnet https URL): pairing
    # QR codes and OAuth redirects.
    public_url: str | None = None


class BackupSettings(_Section):
    # A folder that must exist, e.g. a mounted NAS share; unset turns backups off.
    path: Path | None = None
    keep: int = Field(default=14, ge=1)


class Config(_Section):
    hub: HubSettings = HubSettings()
    backup: BackupSettings = BackupSettings()


# v2 kept plugin settings here. `shelter import-v2` reads them raw into connection settings
# (V10), so until the cutover the hub skips them.
V2_SECTIONS = frozenset({"llm", "agent", "automation", "streams", "screen", "notify"})


def load_config(path: Path) -> Config:
    """The settings in `path`, or the defaults when it does not exist. A v2 file holds the LLM
    key, so one that other users can read is refused."""
    try:
        if not path.exists():
            return Config()
        mode = stat.S_IMODE(path.stat().st_mode)
        if mode & 0o077:
            raise ConfigError(f"{path} is open to other users (mode {mode:o}): chmod 600 {path}")
        data = tomllib.loads(path.read_text())
    except OSError as err:
        raise ConfigError(f"{path}: {err.strerror or err}") from None
    except tomllib.TOMLDecodeError as err:
        raise ConfigError(f"{path}: invalid TOML: {err}") from None
    machine = {name: value for name, value in data.items() if name not in V2_SECTIONS}
    try:
        return Config.model_validate(machine)
    except ValidationError as err:
        raise ConfigError(f"{path}: {_problems(err)}") from None


def _problems(err: ValidationError) -> str:
    problems: list[str] = []
    for error in err.errors():
        where = ".".join(str(part) for part in error["loc"])
        problems.append(f"{where}: {error['msg']}")
    return "; ".join(problems)
