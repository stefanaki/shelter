"""One feed as the engine serves it, and what its source hears of it."""

from shelter_media import Feed, StreamStatus

from shelter_media_plugin.engine import EngineStatus


class Watched:
    def __init__(self, feed: Feed) -> None:
        self.feed = feed
        self.status = EngineStatus(False)
        self.on_since = 0.0
        self.failed: str | None = None  # the last viewer request's failure, until it streams
        self.told: StreamStatus | None = None  # what the source was told last

    def stream_status(self, problem: str | None) -> StreamStatus:
        """What the source hears, with the engine's `problem`."""
        engine, feed = self.status, self.feed
        return StreamStatus(
            streaming=engine.streaming,
            viewers=engine.viewers,
            size=feed.size,
            codec=engine.codec or ("h264" if feed.encode == "h264" else None),
            audio=feed.has_audio if engine.audio is None else engine.audio,
            error=self.failed or problem,
        )
