"""A connection's health, decided in one place (§5.1)."""

import asyncio
from dataclasses import dataclass
from typing import Literal

from shelter_core import describe_error

from shelter.processes import problems
from shelter.supervisor.host import Host

type RunStatus = Literal["starting", "running", "stopped", "error"]
type HealthLevel = Literal["ok", "degraded", "error"]

# Health is asked for while a client waits; a slow check reports as failed.
HEALTH_TIMEOUT = 5.0


@dataclass(frozen=True, slots=True)
class Health:
    level: HealthLevel
    problem: str | None = None


async def connection_health(status: RunStatus, problem: str | None, host: Host | None) -> Health:
    """`error` unless running or by a process's fatal exit; `degraded` by a failing job, the
    plugin's own check or a process that systemd restarts."""
    if status != "running" or host is None:
        return Health(level="error", problem=problem or status)
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT):
            failed, restarting = problems(await host.processes.states())
    except Exception as err:
        failed, restarting = None, f"cannot read its processes: {describe_error(err)}"
    if failed is not None:
        return Health(level="error", problem=failed)
    if failing := host.failing:
        return Health(level="degraded", problem="; ".join(failing))
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT):
            found = await host.connection.health()
    except Exception as err:
        return Health(level="error", problem=f"health check failed: {describe_error(err)}")
    if found is not None or restarting is not None:
        return Health(level="degraded", problem="; ".join(p for p in (found, restarting) if p))
    return Health(level="ok")


def with_ui_problem(health: Health, problem: str | None) -> Health:
    """A connection whose plugin's UI is broken says so; a running one is `degraded`. The UI
    belongs to the plugin, so a stopped connection names it too."""
    if problem is None:
        return health
    found = problem if health.problem is None else f"{health.problem}; {problem}"
    return Health(level="degraded" if health.level == "ok" else health.level, problem=found)
