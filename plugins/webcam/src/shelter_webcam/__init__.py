"""A webcam on the hub's machine: its live picture (and sound) as a `video` stream.

The connection only finds the camera and publishes it (`self.streams.publish`); the streams
plugin captures it, only while someone watches, and serves it to the phone and the TV
(§5.7). Nothing is recorded or kept.
"""

import asyncio
from collections.abc import Sequence
from pathlib import Path

from shelter_core import Connection, ConnectionUnavailable, Page, Plugin, Scope
from shelter_core.forms import Suggestion, SuggestRequest
from shelter_core.video import Source

from shelter_webcam.devices import Machine, best_input
from shelter_webcam.settings import WebcamSettings

LOCAL_ID = "camera"  # its page has the same id, so the UI finds the entity by the page's id
CHECK_SECONDS = 5.0  # how soon an unplugged camera shows as one


class Webcam(Connection[WebcamSettings]):
    def __init__(self, scope: Scope, settings: WebcamSettings) -> None:
        super().__init__(scope, settings)
        self._machine = Machine()
        self._device = self._machine.stable_name(settings.device)
        self._missing = False

    async def start(self) -> None:
        if (problem := self._problem()) is not None:  # the hub retries until it is back
            raise ConnectionUnavailable(problem)
        await self._publish()
        self.every(CHECK_SECONDS, self._check, now=False)

    async def _publish(self) -> None:
        self.streams.publish(
            LOCAL_ID, self.settings.name, await self._source(), guests=self.settings.guests
        )

    async def _source(self) -> Source:
        s = self.settings
        mic = self._machine.microphone(self._device) if s.audio else None
        return Source.device(
            self._device,
            width=s.width,
            height=s.height,
            fps=s.fps,
            input=best_input(await self._machine.formats(self._device)),
            audio=mic.device if mic else None,
            audio_channels=mic.channels if mic else 1,
        )

    def _present(self) -> bool:
        return Path(self._device).exists()

    def _problem(self) -> str | None:
        return None if self._present() else f"no camera at {self._device}"

    async def _check(self) -> None:
        problem = self._problem()
        if (problem is not None) == self._missing:
            return
        if problem is None:  # another camera may be on that port now: ask it again
            await self._publish()
        self.streams.report(LOCAL_ID, problem)
        self._missing = problem is not None

    async def health(self) -> str | None:
        return self._problem()

    def pages(self) -> Sequence[Page]:
        return [
            Page(
                LOCAL_ID,
                self.settings.name,
                icon="camera",
                guests=self.settings.guests,
                entities=[LOCAL_ID],
            )
        ]


async def _cameras(request: SuggestRequest) -> list[Suggestion]:
    # In a thread: the kernel's timeout cannot interrupt a blocking read of /dev or /sys.
    cameras = await asyncio.to_thread(Machine().cameras)
    return [Suggestion(c.path, c.name, c.port) for c in cameras]


PLUGIN = Plugin(
    "webcam",
    "Webcam",
    Webcam,
    guidance=(
        "The webcam (a video entity) shows a live picture. To let the person see it, show "
        "the camera; you cannot see the picture yourself."
    ),
    suggest={"cameras": _cameras},
)
