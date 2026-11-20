"""The hub as a systemd user service, with a nightly backup timer.

`shelter.service` runs `shelter serve`; `shelter-backup.timer` runs `shelter backup
--scheduled` at night. Uninstalling also stops the hub's processes (§5.6): with the hub
gone, nothing else would.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from shelter_core import OperationFailed

from shelter.processes import CommandRunner, SystemdRunner, stop_except, unit_name

SERVICE = "shelter.service"
BACKUP_SERVICE = "shelter-backup.service"
BACKUP_TIMER = "shelter-backup.timer"


def unit_dir(env: Mapping[str, str], home: Path) -> Path:
    return Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "systemd" / "user"


def units(exe: Path) -> dict[str, str]:
    """Each unit file's name and text, for the `shelter` executable `exe`."""
    return {
        SERVICE: f"""\
[Unit]
Description=Shelter home hub

[Service]
ExecStart={exe} serve
Environment=PYTHONUNBUFFERED=1
Restart=on-failure
RestartSec=5
# Connections get time to close their devices cleanly.
TimeoutStopSec=20

[Install]
WantedBy=default.target
""",
        BACKUP_SERVICE: f"""\
[Unit]
Description=Shelter backup (database and config)

[Service]
Type=oneshot
ExecStart={exe} backup --scheduled
""",
        BACKUP_TIMER: """\
[Unit]
Description=Nightly Shelter backup

[Timer]
OnCalendar=*-*-* 03:30
RandomizedDelaySec=15min
# Runs at the next boot when the PC was off at 03:30.
Persistent=true

[Install]
WantedBy=timers.target
""",
    }


@dataclass(frozen=True, slots=True)
class Installed:
    written: tuple[Path, ...]
    # Without linger, user services stop at logout and start only at login.
    linger: bool


@dataclass(frozen=True, slots=True)
class Uninstalled:
    removed: tuple[Path, ...]
    # The hub's processes stopped, as unit names.
    stopped: tuple[str, ...]


class Service:
    """`hub` is the hub's key (`hub_key`): uninstall stops this hub's processes only."""

    def __init__(
        self, run: CommandRunner, *, units_dir: Path, exe: Path, hub: str, user: str
    ) -> None:
        self._run = run
        self._dir = units_dir
        self._exe = exe
        self._hub = hub
        self._user = user

    async def install(self, *, start: bool) -> Installed:
        """Write and enable the units; with `start`, (re)start the hub and the timer."""
        texts = units(self._exe)
        self._refuse_another_hub(texts[SERVICE])
        self._dir.mkdir(parents=True, exist_ok=True)
        written: list[Path] = []
        for name, text in texts.items():
            path = self._dir / name
            path.write_text(text)
            written.append(path)
        await self._ctl("daemon-reload")
        await self._ctl("enable", SERVICE, BACKUP_TIMER)
        if start:
            await self._ctl("restart", SERVICE)
            await self._ctl("start", BACKUP_TIMER)
        return Installed(tuple(written), await self._linger())

    async def uninstall(self) -> Uninstalled:
        """Stop the hub and remove its units, then stop the processes it started."""
        # Fails when the units are not installed; the files are removed either way.
        await self._run(["systemctl", "--user", "disable", "--now", SERVICE, BACKUP_TIMER], {})
        removed: list[Path] = []
        for name in (SERVICE, BACKUP_SERVICE, BACKUP_TIMER):
            path = self._dir / name
            if path.exists():
                path.unlink()
                removed.append(path)
        await self._ctl("daemon-reload")
        stopped = await stop_except(SystemdRunner(self._run, hub=self._hub), lambda _c, _n: False)
        return Uninstalled(tuple(removed), tuple(unit_name(c, n) for c, n in stopped))

    def _refuse_another_hub(self, ours: str) -> None:
        """Another checkout's hub (v1, during a cutover) keeps its unit until it uninstalls."""
        path = self._dir / SERVICE
        if not path.exists():
            return
        found = [line for line in path.read_text().splitlines() if line.startswith("ExecStart=")]
        wanted = [line for line in ours.splitlines() if line.startswith("ExecStart=")]
        if found != wanted:
            started = found[0].removeprefix("ExecStart=") if found else "something else"
            raise OperationFailed(
                f"{path} runs {started}: uninstall that hub first (`shelter service uninstall` "
                "in its checkout)"
            )

    async def _linger(self) -> bool:
        result = await self._run(
            ["loginctl", "show-user", self._user, "--property=Linger", "--value"], {}
        )
        return result.out.strip() == "yes"

    async def _ctl(self, *args: str) -> None:
        result = await self._run(["systemctl", "--user", *args], {})
        if result.code != 0:
            why = result.err.strip() or f"exit code {result.code}"
            raise OperationFailed(f"systemctl --user {' '.join(args)}: {why}")
