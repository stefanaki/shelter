"""The shared `running` fixture: a hub with the notes plugin on a real socket."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from live import NOTES, Running, serve


@pytest.fixture
async def running(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES]) as running:
        yield running
