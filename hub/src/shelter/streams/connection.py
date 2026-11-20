"""The streams connection (§6.2): runs go2rtc and attaches it to the hub's stream registry.

It adds no entities of its own; the streams belong to the plugins that publish them.
"""

from pathlib import Path

from shelter_core import Connection, Scope

from shelter.streams.config import Credentials
from shelter.streams.go2rtc import PROCESS, Go2rtc
from shelter.streams.machine import X264, LocalMachine, Machine, choose_encoder, find_network
from shelter.streams.settings import StreamsSettings

PASSWORD = "go2rtc_password"  # in the connection's store

NOT_INSTALLED = (
    "go2rtc is not installed (looked for {}): install it, or set [streams] go2rtc in "
    "config.toml to where it is"
)
NO_FFMPEG = (
    "ffmpeg is not installed: go2rtc needs it to capture and encode "
    "(Fedora: sudo dnf install ffmpeg; Raspberry Pi OS: sudo apt install ffmpeg)"
)


class StreamsConnection(Connection[StreamsSettings]):
    def __init__(self, scope: Scope, settings: StreamsSettings) -> None:
        super().__init__(scope, settings)
        self._machine: Machine = LocalMachine()
        self._engine: Go2rtc | None = None

    async def start(self) -> None:
        s = self.settings
        problem = self._missing()
        if problem is None:
            credentials = await self._credentials()
            encoder = await choose_encoder(self._machine, s.encoder)
            # It runs on from before this start: a hub restart leaves viewers watching. The
            # registry syncs it once the hub's connections have settled.
            self.processes.keep(PROCESS)
        else:
            credentials, encoder = Credentials.new(), X264
        engine = Go2rtc(
            settings=s,
            binary=self._machine.which(s.go2rtc) or Path(s.go2rtc),
            credentials=credentials,
            processes=self.processes,
            http=self.http,
            log=self.log,
            encoder=encoder,
            network=await find_network(self._machine, s.interfaces),
            problem=problem,
        )
        where = ", ".join(engine.network.interfaces) or "every interface"
        self.log.info("go2rtc: encoding with %s; WebRTC on %s", engine.encoder, where)
        self._engine = engine
        self.spawn(self.streams.serve(engine))

    def _missing(self) -> str | None:
        """Why streams cannot work here (a prerequisite is missing), or None."""
        if self._machine.which("ffmpeg") is None:
            return NO_FFMPEG
        if self._machine.which(self.settings.go2rtc) is None:
            return NOT_INSTALLED.format(self.settings.go2rtc)
        return None

    async def _credentials(self) -> Credentials:
        # Made once and kept: new ones would change go2rtc's config, and so restart it, on
        # every hub start.
        password = await self.store.get(PASSWORD)
        if isinstance(password, str) and password:
            return Credentials("shelter", password)
        credentials = Credentials.new()
        await self.store.set(PASSWORD, credentials.password)
        return credentials

    async def health(self) -> str | None:
        if self._engine is None:
            return None
        return self._engine.problem
