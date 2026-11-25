from pydantic import Field
from shelter_core import ConnectionUnavailable, NotFound, State, Value
from shelter_media import Feed, Stream, StreamRequest, StreamSource, StreamStatus


class CameraFeatures(Value):
    audio: bool = Field(description="It sends its microphone's sound with the picture")


class CameraState(State, StreamStatus):
    """Who watches the camera and how its picture goes, as the media plugin tells it."""

    features: CameraFeatures


class Camera(StreamSource[CameraState]):
    """A camera on the hub's machine. Its feed is the picture the media plugin encodes while
    someone watches; nothing is recorded."""

    def __init__(self, local_id: str, *, name: str, guests: bool, feed: Feed) -> None:
        super().__init__(local_id, name=name, guests=guests)
        self._feed = feed
        self._missing: str | None = None
        self._told = StreamStatus(streaming=False)
        self._show()

    async def stream(self, request: StreamRequest) -> Stream:
        if request.item is not None:
            raise NotFound(f"{self.name} has no items, only its own picture")
        if self._missing is not None:
            raise ConnectionUnavailable(self._missing)
        return self._feed

    async def streaming(self, status: StreamStatus) -> None:
        self._told = status
        self._show()

    @property
    def missing(self) -> str | None:
        """Why the camera is not there, while it is not."""
        return self._missing

    def unplugged(self, problem: str) -> None:
        self._missing = problem
        self._show()

    def plugged(self, feed: Feed) -> None:
        self._feed = feed
        self._missing = None
        self._show()

    def _show(self) -> None:
        told = self._told
        self.state = CameraState(
            **told.model_dump(exclude={"size", "error"}),
            size=told.size or self._feed.size,
            # A missing camera is why it does not work, whatever the engine last said.
            error=self._missing or told.error,
            features=CameraFeatures(audio=self._feed.has_audio),
        )
