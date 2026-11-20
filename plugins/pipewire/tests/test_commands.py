"""The command seam with real child processes (`sh`), as the plugin runs pactl and
bluetoothctl."""

import pytest
from shelter_core import OperationFailed
from shelter_pipewire.commands import Subprocess


async def test_run_gives_stdout() -> None:
    assert await Subprocess().run(["sh", "-c", "echo out; echo err >&2"]) == "out\n"


async def test_a_failure_gives_its_last_error_line() -> None:
    with pytest.raises(OperationFailed, match="sh -c failed: No such entity"):
        await Subprocess().run(["sh", "-c", "echo Failure >&2; echo No such entity >&2; exit 1"])


async def test_a_command_that_takes_too_long_is_killed() -> None:
    with pytest.raises(OperationFailed, match="sh -c took too long"):
        await Subprocess().run(["sh", "-c", "sleep 5"], limit=0.05)


async def test_a_missing_program_says_so() -> None:
    with pytest.raises(OperationFailed, match="not-a-shelter-tool is not installed"):
        await Subprocess().run(["not-a-shelter-tool"])


async def test_follow_gives_each_line_until_the_command_ends() -> None:
    lines = [line async for line in Subprocess().follow(["sh", "-c", "echo a; echo b"])]
    assert lines == ["a\n", "b\n"]
