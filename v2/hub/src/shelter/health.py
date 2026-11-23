"""A connection's health, decided in one place (§5.1). `View` adds its plugin's UI problem
with `with_ui_problem`: the UI belongs to the plugin, not to the running connection."""

import asyncio

from shelter_core import describe_error

from shelter.processes import problems
from shelter.scope import Scope
from shelter.wire import Health, RunStatus

# Health is asked for while a client waits; a slow check reports as failed.
HEALTH_TIMEOUT = 5.0


async def connection_health(status: RunStatus, problem: str | None, scope: Scope | None) -> Health:
    """`error` unless running or by a process's fatal exit; `degraded` by a failing job, the
    plugin's own check or a process that systemd restarts."""
    if status != "running" or scope is None:
        return Health(level="error", problem=problem or status)
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT):
            failed, down = problems(await scope.processes.states())
    except Exception as err:
        failed, down = None, f"cannot read its processes: {describe_error(err)}"
    if failed is not None:
        return Health(level="error", problem=failed)
    if failing := scope.failing:
        return Health(level="degraded", problem="; ".join(failing))
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT):
            found = await scope.instance.health()
    except Exception as err:
        return Health(level="error", problem=f"health check failed: {describe_error(err)}")
    if found is not None or down is not None:
        return Health(level="degraded", problem="; ".join(p for p in (found, down) if p))
    return Health(level="ok")


def with_ui_problem(health: Health, problem: str | None) -> Health:
    """A connection whose plugin's UI is broken says so; a running one is `degraded`."""
    if problem is None:
        return health
    found = problem if health.problem is None else f"{health.problem}; {problem}"
    return Health(level="degraded" if health.level == "ok" else health.level, problem=found)
