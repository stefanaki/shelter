"""One Jellyfin server, as one user: its library entity, and the session that the library's
requests and streams use."""

import secrets

from shelter_core import Connection, ConnectionHost, describe_error
from shelter_media import LibraryFeatures, LibraryState

from shelter_jellyfin.entities import JellyfinLibrary
from shelter_jellyfin.progress import Progress
from shelter_jellyfin.server import Server
from shelter_jellyfin.settings import JellyfinSettings

VERSION = "0.1.0"
LOCAL_ID = "library"
STORE_DEVICE = "device_id"
PING_SECONDS = 60.0
WARM_TIMEOUT = 60.0


class Jellyfin(Connection[JellyfinSettings]):
    def __init__(self, host: ConnectionHost[JellyfinSettings]) -> None:
        super().__init__(host)
        self._server = Server(
            self.http,
            self.settings.url,
            self.settings.username,
            self.settings.password.get_secret_value(),
            version=VERSION,
        )
        progress = Progress(self._server, self.log)
        self._library = JellyfinLibrary(
            LOCAL_ID, self.settings.name, self._server, progress, self._warm_up
        )

    async def start(self) -> None:
        # A wrong password or no server fails the start.
        await self._server.login(await self._device_id())
        info = await self._server.info()
        server = f"{info.server_name or 'Jellyfin'} (Jellyfin {info.version or '?'})"
        state = LibraryState(server=server, features=LibraryFeatures(streams=True))
        self.add(self._library).state = state
        self.every(PING_SECONDS, self._ping, now=False)

    async def _device_id(self) -> str:
        """Jellyfin lists a session per device: keep one id across restarts."""
        stored = await self.store.get(STORE_DEVICE)
        if isinstance(stored, str) and stored:
            return stored
        device_id = f"shelter-hub-{secrets.token_hex(6)}"
        await self.store.set(STORE_DEVICE, device_id)
        return device_id

    async def _ping(self) -> None:
        await self._server.info()

    def _warm_up(self, path: str) -> None:
        self.spawn(self._warm(path))

    async def _warm(self, path: str) -> None:
        """An extraction can take longer than a player waits. A failed warm-up does not matter."""
        try:
            await self._server.fetch(path, WARM_TIMEOUT)
        except Exception as err:
            self.log.debug("warming a subtitle up: %s", describe_error(err))
