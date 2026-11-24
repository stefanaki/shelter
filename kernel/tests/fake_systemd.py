"""A user systemd manager in memory, at the command seam: `systemctl --user` and
`systemd-run --user` as `SystemdRunner` and `Service` call them, and `loginctl`."""

import fnmatch
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from shelter.processes import CommandResult


@dataclass
class Unit:
    description: str
    argv: list[str]
    env: dict[str, str]
    # Exit codes systemd does not restart on.
    prevent: set[int] = field(default_factory=set[int])
    active: str = "active"
    sub: str = "running"
    status: int = 0
    killed: bool = False
    starts: int = 1


class FakeSystemd:
    def __init__(self) -> None:
        self.units: dict[str, Unit] = {}
        self.commands: list[list[str]] = []
        self.broken = False
        # Units whose stop fails.
        self.stuck: set[str] = set()
        self.enabled: set[str] = set()
        self.reloads = 0
        self.linger = False

    async def __call__(self, argv: Sequence[str], env: Mapping[str, str]) -> CommandResult:
        self.commands.append(list(argv))
        if self.broken:
            return CommandResult(1, "", "Failed to connect to bus")
        if list(argv[:2]) == ["systemctl", "--user"]:
            return self._ctl(list(argv[2:]))
        if list(argv[:2]) == ["systemd-run", "--user"]:
            return self._run(list(argv[2:]), env)
        if argv[0] == "loginctl":
            return CommandResult(0, "yes\n" if self.linger else "no\n", "")
        return CommandResult(127, "", f"{argv[0]}: not found")

    def add(self, unit: str, description: str, argv: Sequence[str] = ("true",)) -> None:
        """A unit started by someone else, or by a hub before it restarted."""
        self.units[unit] = Unit(description, list(argv), {})

    def exit(self, unit: str, code: int, *, killed: bool = False) -> None:
        """The program exits; systemd restarts it unless `code` prevents that."""
        found = self.units[unit]
        found.status, found.killed = code, killed
        if not killed and code in found.prevent:
            found.active, found.sub = "failed", "failed"
        else:
            found.active, found.sub = "activating", "auto-restart"

    def running(self) -> list[str]:
        return sorted(u for u, unit in self.units.items() if unit.active != "failed")

    def _ctl(self, args: list[str]) -> CommandResult:
        match args:
            case ["show", unit, _]:
                found = self.units.get(unit)
                if found is None:
                    return CommandResult(0, "LoadState=not-found\nActiveState=inactive\n", "")
                lines = [
                    "LoadState=loaded",
                    f"ActiveState={found.active}",
                    f"SubState={found.sub}",
                    f"ExecMainStatus={found.status}",
                    f"ExecMainCode={2 if found.killed else 1}",
                    f"Description={found.description}",
                ]
                return CommandResult(0, "\n".join(lines) + "\n", "")
            case ["stop", unit]:
                if unit in self.stuck:
                    return CommandResult(1, "", f"Job for {unit} failed")
                found = self.units.get(unit)
                # A stopped transient unit goes away; a failed one stays until reset.
                if found is not None and found.active != "failed":
                    del self.units[unit]
                return CommandResult(0, "", "")
            case ["reset-failed", unit]:
                found = self.units.get(unit)
                if found is not None and found.active == "failed":
                    del self.units[unit]
                return CommandResult(0, "", "")
            case ["daemon-reload"]:
                self.reloads += 1
                return CommandResult(0, "", "")
            case ["enable", *names]:
                self.enabled.update(names)
                return CommandResult(0, "", "")
            case ["disable", "--now", *names]:
                for name in names:
                    self.enabled.discard(name)
                    self.units.pop(name, None)
                return CommandResult(0, "", "")
            case ["restart" | "start", unit]:
                self.units[unit] = Unit(unit, [], {})
                return CommandResult(0, "", "")
            case ["list-units", *_, pattern]:
                lines = [
                    f"{name} loaded {unit.active} {unit.sub} {unit.description}"
                    for name, unit in self.units.items()
                    if fnmatch.fnmatch(name, pattern)
                ]
                return CommandResult(0, "\n".join(lines), "")
            case _:
                return CommandResult(1, "", f"unknown command {args}")

    def _run(self, args: list[str], env: Mapping[str, str]) -> CommandResult:
        split = args.index("--")
        options, argv = args[:split], args[split + 1 :]
        values: dict[str, str] = {}
        for option in options:
            key, _, value = option.partition("=")
            values[key] = value
        unit = values["--unit"]
        if unit in self.units:
            return CommandResult(1, "", f"Unit {unit} was already loaded")
        names = [o.removeprefix("--setenv=") for o in options if o.startswith("--setenv=")]
        prevent = {
            int(code)
            for o in options
            if o.startswith("--property=RestartPreventExitStatus=")
            for code in o.partition("Status=")[2].split()
        }
        self.units[unit] = Unit(
            values["--description"], argv, {name: env[name] for name in names}, prevent
        )
        return CommandResult(0, "", "")
