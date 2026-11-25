"""A webcam on the hub's machine: its live picture (and sound) as a stream source.

The connection finds the camera and gives its feed; the media plugin captures it, only
while someone watches, and serves it to the phone and the TV. Nothing is recorded or kept.
"""

from pathlib import Path

from shelter_core import Connection, ConnectionHost, ConnectionUnavailable
from shelter_media import Feed

from shelter_webcam.devices import Machine, best_input
from shelter_webcam.entities import Camera
from shelter_webcam.settings import WebcamSettings

LOCAL_ID = "camera"
CHECK_SECONDS = 5.0  # how soon an unplugged camera shows as one


class Webcam(Connection[WebcamSettings]):
    def __init__(
        self,
        host: ConnectionHost[WebcamSettings],
        machine: Machine | None = None,
        check_seconds: float = CHECK_SECONDS,
    ) -> None:
        super().__init__(host)
        self._machine = machine or Machine()
        self._check_seconds = check_seconds
        self._device = self._machine.stable_name(self.settings.device)
        self._camera: Camera | None = None

    async def start(self) -> None:
        if (problem := self._problem()) is not None:  # the hub retries until it is back
            raise ConnectionUnavailable(problem)
        s = self.settings
        camera = Camera(LOCAL_ID, name=s.name, guests=s.guests, feed=await self._feed())
        self._camera = self.add(camera)
        self.every(self._check_seconds, self._check, now=False)

    async def _feed(self) -> Feed:
        s = self.settings
        mic = self._machine.microphone(self._device) if s.audio else None
        return Feed.device(
            self._device,
            width=s.width,
            height=s.height,
            fps=s.fps,
            input=best_input(await self._machine.formats(self._device)),
            audio=mic.device if mic else None,
            audio_channels=mic.channels if mic else 1,
        )

    def _problem(self) -> str | None:
        return None if Path(self._device).exists() else f"no camera at {self._device}"

    async def _check(self) -> None:
        camera = self._camera
        problem = self._problem()
        if camera is None or problem == camera.missing:
            return
        if problem is None:  # another camera may be on that port now: ask it again
            camera.plugged(await self._feed())
        else:
            camera.unplugged(problem)

    async def health(self) -> str | None:
        return self._problem()
