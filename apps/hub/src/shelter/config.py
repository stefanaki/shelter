"""Machine settings from `config.toml`, written only by the person, and where files live
(§5.7). Connections' settings are in the database (V10)."""

import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from shelter_core import ConfigError, Locale, summarize


@dataclass(frozen=True, slots=True)
class Paths:
    config_dir: Path
    data_dir: Path
    # Files that live only while the hub runs: the admin socket.
    runtime_dir: Path

    @classmethod
    def from_env(cls, env: Mapping[str, str], home: Path) -> "Paths":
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

    @property
    def processes_dir(self) -> Path:
        return self.runtime_dir / "processes"

    @property
    def processes_data_dir(self) -> Path:
        return self.data_dir / "processes"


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


def load_config(path: Path) -> Config:
    """The settings in `path`, or the defaults when it does not exist. The file holds no
    secret (V10), so its mode is the person's choice."""
    try:
        if not path.exists():
            return Config()
        data = tomllib.loads(path.read_text())
    except OSError as err:
        raise ConfigError(f"{path}: {err.strerror or err}") from None
    except tomllib.TOMLDecodeError as err:
        raise ConfigError(f"{path}: invalid TOML: {err}") from None
    try:
        return Config.model_validate(data)
    except ValidationError as err:
        raise ConfigError(f"{path}: {summarize(err, 'the file')}") from None
