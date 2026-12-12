import asyncio
from collections.abc import Awaitable


def cancelling() -> bool:
    """The current task is being cancelled, though an error may have replaced the
    `CancelledError`."""
    task = asyncio.current_task()
    return task is not None and task.cancelling() > 0


class Owned[T]:
    """`work` as a task of `group`, for work that must not end with the task that waits for
    it. Its error does not end the group, as a task's own would: once `task` is done,
    `result` gives its value or raises its error."""

    def __init__(self, group: asyncio.TaskGroup, work: Awaitable[T]) -> None:
        self._values: list[T] = []
        self._errors: list[Exception] = []
        self.task: asyncio.Task[None] = group.create_task(self._run(work))

    async def _run(self, work: Awaitable[T]) -> None:
        try:
            self._values.append(await work)
        except Exception as err:
            self._errors.append(err)

    def result(self) -> T:
        if self._errors:
            raise self._errors[0]
        return self._values[0]
