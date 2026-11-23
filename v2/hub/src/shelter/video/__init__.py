"""Live video (§5.7): the stream registry and each connection's `self.streams`."""

from shelter.video.connection import ConnectionStreams
from shelter.video.registry import VideoRegistry

__all__ = ["ConnectionStreams", "VideoRegistry"]
