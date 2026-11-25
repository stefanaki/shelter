"""A call from outside the kernel, answered: a client's socket and the admin socket both run
their calls here, so an error becomes the same `result` on both."""

import logging

from pydantic_core import to_jsonable_python
from shelter_core import Caller, OperationFailed, ShelterError, describe_error

from shelter.operations import Operations
from shelter.wire import CallMessage, ResultMessage, error_out

log = logging.getLogger(__name__)


async def answer(operations: Operations, call: CallMessage, caller: Caller) -> ResultMessage:
    try:
        result = await operations.call(
            call.target, call.op, call.args, caller, confirmed=call.confirmed
        )
        return ResultMessage(id=call.id, ok=True, result=to_jsonable_python(result))
    except ShelterError as err:
        return ResultMessage(id=call.id, ok=False, error=error_out(err))
    except Exception as err:
        log.exception("%s from %s failed", call.op, caller.name)
        failed = OperationFailed(f"{call.op} failed: {describe_error(err)}")
        return ResultMessage(id=call.id, ok=False, error=error_out(failed))
