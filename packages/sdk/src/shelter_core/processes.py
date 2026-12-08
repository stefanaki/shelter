"""Programs a connection runs that outlive the hub (§5.6), e.g. a Spotify player per PC."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

type ProcessStatus = Literal["running", "restarting", "failed", "stopped"]


@dataclass(frozen=True, slots=True)
class ProcessState:
    name: str
    status: ProcessStatus
    exit_code: int | None = None
    # Why it failed or restarts, in plain words.
    message: str = ""


class Processes(Protocol):
    """A connection's processes, by name: lowercase letters, digits and `_`."""

    @property
    def directory(self) -> Path:
        """Where its processes' files go (a config they read). Only this hub and connection
        use it; it is in the hub's runtime directory, which a reboot empties, and may not
        exist yet."""
        ...

    @property
    def data_directory(self) -> Path:
        """Where its processes keep state that must outlive a reboot (a network's keys). Only
        this hub and connection use it; it is in the hub's data directory and may not exist
        yet. A backup holds it; removing the connection deletes it."""
        ...

    async def ensure(
        self,
        name: str,
        argv: Sequence[str],
        *,
        env: Mapping[str, str] | None = None,
        fatal_exit_codes: Mapping[int, str] | None = None,
        restart_seconds: float = 5.0,
    ) -> ProcessState:
        """Have it running with exactly this spec: started if it is not, restarted if it
        runs with another spec, left alone otherwise, also across hub restarts.

        Secrets go in `env`, never in `argv`. An exit with a code in `fatal_exit_codes` is
        not restarted; the connection's health shows the code's message."""
        ...

    def keep(self, name: str) -> None:
        """Leave it running through this start's sweep: the connection ensures it later.
        After a start, the processes it neither ensured nor kept are stopped."""
        ...
