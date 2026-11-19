"""A connection's health, decided in one place (§5.1)."""

import asyncio

from shelter_core import describe_error

from shelter.scope import Scope
from shelter.wire import Health, RunStatus

# Health is asked for while a client waits; a slow check reports as failed.
HEALTH_TIMEOUT = 5.0


async def connection_health(status: RunStatus, problem: str | None, scope: Scope | None) -> Health:
    """`error` unless running; `degraded` by a failing job or the plugin's own check."""
    if status != "running" or scope is None:
        return Health(level="error", problem=problem or status)
    if failing := scope.failing:
        return Health(level="degraded", problem="; ".join(failing))
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT):
            found = await scope.instance.health()
    except Exception as err:
        return Health(level="error", problem=f"health check failed: {describe_error(err)}")
    if found is not None:
        return Health(level="degraded", problem=found)
    return Health(level="ok")
