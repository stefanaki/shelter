"""Connections' processes as systemd user units (§5.6, D16)."""

from shelter.processes.connection import ConnectionProcesses, NoProcesses, problems, stop_except
from shelter.processes.spec import ProcessRunner, ProcessSpec, describe_exit, unit_name
from shelter.processes.systemd import (
    CommandResult,
    CommandRunner,
    SystemdRunner,
    hub_key,
    run_command,
)

__all__ = [
    "CommandResult",
    "CommandRunner",
    "ConnectionProcesses",
    "NoProcesses",
    "ProcessRunner",
    "ProcessSpec",
    "SystemdRunner",
    "describe_exit",
    "hub_key",
    "problems",
    "run_command",
    "stop_except",
    "unit_name",
]
