"""A connection's `self.streams`: what it published, taken back when it stops."""

from shelter_core import ConnectionUnavailable
from shelter_core.video import Engine, Source, Video

from shelter.connection_entities import ConnectionEntities
from shelter.video.registry import VideoRegistry

_LIVE = ("live", "snapshot")


class ConnectionStreams:
    def __init__(
        self, connection: str, entities: ConnectionEntities, registry: VideoRegistry
    ) -> None:
        self._connection = connection
        self._entities = entities
        self._registry = registry
        self._mine: set[str] = set()
        self._closed = False

    def publish(self, local_id: str, name: str, source: Source, *, guests: bool = False) -> None:
        self._check_open()
        capabilities = (*_LIVE, "audio") if source.has_audio else _LIVE
        handle = self._entities.add(local_id, Video, name, capabilities=capabilities, guests=guests)
        entity_id = handle.entity.id
        self._registry.publish(entity_id, source, handle)
        self._mine.add(entity_id)

    def report(self, local_id: str, error: str | None) -> None:
        self._check_open()
        self._registry.report(f"{self._connection}.{local_id}", error)

    async def serve(self, engine: Engine) -> None:
        self._check_open()
        await self._registry.serve(engine)

    def close(self) -> None:
        self._closed = True
        for entity_id in self._mine:
            self._registry.unpublish(entity_id)
        self._mine.clear()

    def _check_open(self) -> None:
        if self._closed:
            raise ConnectionUnavailable(f"connection {self._connection!r} has stopped")
