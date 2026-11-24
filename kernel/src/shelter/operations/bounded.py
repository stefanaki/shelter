"""A plugin's code under a deadline, with its errors in the core hierarchy."""

import asyncio
import logging
from collections.abc import Awaitable

from shelter_core import OperationFailed, OperationTimeout, ShelterError, describe_error

log = logging.getLogger(__name__)


async def bounded[T](what: str, seconds: float, call: Awaitable[T]) -> T:
    """Await `call` for at most `seconds`. An error that is not a `ShelterError` becomes
    `OperationFailed`; the deadline passing is `OperationTimeout`."""
    deadline = asyncio.timeout(seconds)
    try:
        async with deadline:
            return await call
    except ShelterError:
        raise
    except Exception as err:
        if isinstance(err, TimeoutError) and deadline.expired():
            raise OperationTimeout(f"{what} timed out after {seconds} s") from None
        raise failed(what, err) from err


def failed(what: str, err: Exception) -> OperationFailed:
    """`err` from a plugin's code, logged with its traceback."""
    log.error("%s failed", what, exc_info=err)
    return OperationFailed(f"{what} failed: {describe_error(err)}")
