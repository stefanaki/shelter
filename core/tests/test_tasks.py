import asyncio

import pytest
from shelter_core import NotFound, task_group


async def test_the_first_error_comes_out_as_it_is() -> None:
    async def fail() -> None:
        raise NotFound("no album 7")

    with pytest.raises(NotFound, match="no album 7") as caught:
        async with task_group() as group:
            group.create_task(fail())
    assert caught.value.__cause__ is None


async def test_the_other_calls_are_cancelled() -> None:
    cancelled = asyncio.Event()

    async def wait() -> None:
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.set()
            raise

    async def fail() -> None:
        await asyncio.sleep(0)
        raise NotFound("gone")

    with pytest.raises(NotFound):
        async with task_group() as group:
            group.create_task(wait())
            group.create_task(fail())
    assert cancelled.is_set()


async def test_the_calls_finish_before_the_block_ends() -> None:
    async def answer(value: int) -> int:
        await asyncio.sleep(0)
        return value

    async with task_group() as group:
        first = group.create_task(answer(1))
        second = group.create_task(answer(2))
    assert (first.result(), second.result()) == (1, 2)
