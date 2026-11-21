"""Machine settings from `config.toml`, written only by the person (D8), and where files live.

The kernel reads `[hub]`, `[llm]`, `[agent]` and `[backup]`; any other table is a single
plugin's (§4.7).
"""

import stat
import tomllib
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, SecretStr, ValidationError
from shelter_core import ConfigError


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


type Locale = Literal["en", "el"]


class _Section(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class HubSettings(_Section):
    host: str = "0.0.0.0"
    port: int = Field(default=8080, ge=1, le=65535)
    locale: Locale = "en"
    # How owners' phones reach the hub (e.g. the tailnet https URL); used in pairing QR codes.
    public_url: str | None = None


class LLMSettings(_Section):
    base_url: str = "https://openrouter.ai/api/v1"
    model: str = ""
    api_key: SecretStr | None = None
    # Mark prompt cache points (`cache_control`); off for an endpoint that refuses them.
    cache: bool = True


class AgentSettings(_Section):
    enabled: bool = True
    # Each request costs money; guests get the agent only when set.
    guests: bool = False
    max_rounds: int = Field(default=8, ge=1, le=30)
    max_tokens: int = Field(default=1024, ge=64)
    # A runaway guard; money limits live at the provider.
    daily_runs: int = Field(default=300, ge=1)
    session_idle_minutes: float = Field(default=30.0, gt=0)
    keep_days: int = Field(default=30, ge=1)


class BackupSettings(_Section):
    # A folder that must exist, e.g. a mounted NAS share; unset turns backups off.
    path: Path | None = None
    keep: int = Field(default=14, ge=1)


type _Table = dict[str, JsonValue]


class Config(_Section):
    hub: HubSettings = HubSettings()
    llm: LLMSettings = LLMSettings()
    agent: AgentSettings = AgentSettings()
    backup: BackupSettings = BackupSettings()
    # Every other table, by plugin id: a single plugin's settings (`[automation]`), which
    # that plugin's own model validates.
    plugins: dict[str, _Table] = Field(default_factory=dict[str, _Table])


_KERNEL = frozenset({"hub", "llm", "agent", "backup"})


def load_config(path: Path) -> Config:
    """The settings in `path`, or the defaults when it does not exist. The file holds the
    LLM key, so one that other users can read is refused."""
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
    kernel = {name: data.pop(name) for name in _KERNEL & data.keys()}
    try:
        return Config.model_validate({**kernel, "plugins": data})
    except ValidationError as err:
        raise ConfigError(f"{path}: {_problems(err)}") from None


def _problems(err: ValidationError) -> str:
    def where(loc: tuple[int | str, ...]) -> str:
        # A plugin's table is top-level in the file.
        parts = loc[1:] if loc[:1] == ("plugins",) else loc
        return ".".join(str(part) for part in parts)

    return "; ".join(f"{where(e['loc'])}: {e['msg']}" for e in err.errors())
