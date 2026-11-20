"""What a process is to the hub: its spec, its unit, and the runner seam."""

import hashlib
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Protocol

from shelter_core import PluginContractError, ProcessState

# Like connection ids: no dashes, which separate the two in the unit name.
_NAME = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
UNIT_PREFIX = "shelter-"


@dataclass(frozen=True, slots=True)
class ProcessSpec:
    connection: str
    name: str
    argv: tuple[str, ...]
    env: Mapping[str, str] = field(default_factory=dict[str, str])
    # Exit code -> what it means; such an exit is not restarted.
    fatal_exit_codes: Mapping[int, str] = field(default_factory=dict[int, str])
    restart_seconds: float = 5.0

    def __post_init__(self) -> None:
        check_name(self.connection, self.name)
        if not self.argv:
            raise PluginContractError(f"{self.connection}: process {self.name}: argv is empty")
        if self.restart_seconds <= 0:
            raise PluginContractError(
                f"{self.connection}: process {self.name}: restart_seconds must be positive"
            )

    @property
    def unit(self) -> str:
        return unit_name(self.connection, self.name)

    @property
    def hash(self) -> str:
        """Changes when anything about how it runs changes, secrets included."""
        data = {
            "argv": list(self.argv),
            "env": dict(sorted(self.env.items())),
            "fatal": sorted(self.fatal_exit_codes),
            "restart": self.restart_seconds,
        }
        return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:16]


def check_name(connection: str, name: str) -> None:
    if not _NAME.match(name):
        raise PluginContractError(
            f"{connection}: process name {name!r}: use lowercase letters, digits and _, "
            "starting with a letter"
        )


def unit_name(connection: str, name: str) -> str:
    return f"{UNIT_PREFIX}{connection}-{name}.service"


def describe_exit(code: int | None, fatal: Mapping[int, str]) -> str:
    """An exit for people: the plugin's words for a fatal code, else what happened."""
    if code is not None and code in fatal:
        return fatal[code]
    if code is None:
        return "it stopped"
    if code < 0:
        return f"killed by signal {-code}"
    return f"exited with code {code}"


class ProcessRunner(Protocol):
    """Runs every connection's processes. One per hub."""

    async def ensure(self, spec: ProcessSpec) -> ProcessState: ...
    async def stop(self, connection: str, name: str) -> ProcessState: ...
    async def state(self, connection: str, name: str) -> ProcessState: ...
    async def owned(self) -> list[tuple[str, str]]:
        """(connection, name) of each process this hub runs, also from before a restart."""
        ...
