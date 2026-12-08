"""What the supervisor cleans up itself: the processes of connections that are gone or off,
and the process data of removed ones."""

import asyncio
import logging
import shutil
from collections.abc import Collection
from pathlib import Path

from shelter_core import describe_error

from shelter.processes import ProcessRunner, stop_except

log = logging.getLogger(__name__)


async def sweep_leftovers(runner: ProcessRunner, running: Collection[str]) -> None:
    """Stop the processes of every connection that is not in `running`."""
    try:
        await stop_except(runner, lambda connection, _: connection in running)
    except Exception as err:
        log.warning("cannot check for leftover processes: %s", describe_error(err))


async def stop_processes(runner: ProcessRunner, connection: str) -> None:
    """For a connection switched off or removed; a restart leaves them running."""
    try:
        await stop_except(runner, lambda other, _: other != connection)
    except Exception as err:
        log.warning(
            "connection %s: stopping its processes failed: %s", connection, describe_error(err)
        )


async def delete_data(connection: str, directory: Path) -> None:
    """A failure is logged: the connection is already gone."""
    try:
        await asyncio.to_thread(shutil.rmtree, directory)
    except FileNotFoundError:
        return
    except OSError as err:
        log.warning(
            "connection %s: deleting its process data failed: %s", connection, describe_error(err)
        )
