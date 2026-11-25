"""Suggestions for the camera field: the cameras plugged into the machine."""

import asyncio
from collections.abc import Callable

from shelter_core.forms import Suggestion, SuggestRequest, SuggestSource

from shelter_webcam.devices import Machine


def suggestions(machine: Callable[[], Machine]) -> dict[str, SuggestSource]:
    """The source for `device`; `machine` reaches the machine at each ask."""

    async def cameras(request: SuggestRequest) -> list[Suggestion]:
        # In a thread: the kernel's timeout cannot interrupt a blocking read of /dev or /sys.
        found = await asyncio.to_thread(machine().cameras)
        return [Suggestion(c.path, c.name, c.port) for c in found]

    return {"cameras": cameras}
