"""The hub's assembly: every kernel part, built once from the config and the plugins."""

import asyncio
import importlib.metadata
import logging
import time
from collections.abc import AsyncGenerator, Callable, Sequence
from contextlib import asynccontextmanager

import httpx
from shelter_core import Plugin

from shelter.admin_ops import add_admin_operations
from shelter.agent import (
    AGENT_CHANNEL,
    LLM,
    Agent,
    AgentChannel,
    AgentOps,
    AgentStore,
    OpenAICompatible,
    Toolbox,
)
from shelter.auth import Clients, Pairing
from shelter.channels import Channels
from shelter.config import Config, Paths
from shelter.connections import Connections
from shelter.db import ClientRows, ConnectionRows, Database, LastStates
from shelter.discovery import entity_types
from shelter.media import MediaImages
from shelter.oauth import Logins
from shelter.operations import Operations
from shelter.pairing_channel import PAIRING_CHANNEL, PairingChannel
from shelter.persister import Persister
from shelter.ping_channel import PING_CHANNEL, PingChannel
from shelter.processes import NoProcesses, ProcessRunner
from shelter.routes import PluginRoutes
from shelter.sessions import Sessions
from shelter.state import State
from shelter.supervisor import Supervisor
from shelter.uis import PluginUis, UiLocator, find_ui
from shelter.video import VideoRegistry
from shelter.view import View

log = logging.getLogger(__name__)


class Hub:
    """The parts are built here without I/O, so routes can take them before the hub runs.
    `running` opens the database, loads what is stored and runs the background work.
    Without `processes` the hub runs none: a connection that needs one fails to start.
    Without `llm` the agent's model comes from `[llm]`."""

    def __init__(
        self,
        *,
        config: Config,
        paths: Paths,
        plugins: Sequence[Plugin],
        clock: Callable[[], float] = time.time,
        locate_ui: UiLocator = find_ui,
        transport: httpx.AsyncBaseTransport | None = None,
        processes: ProcessRunner | None = None,
        llm: LLM | None = None,
    ) -> None:
        self.config = config
        self.paths = paths
        self._db = Database(paths.database)
        processes = processes or NoProcesses()
        # Plugins bound each call with `asyncio.timeout`; this only bounds a stuck socket.
        # `transport` replaces the network, for tests of plugins against their services.
        self._http = httpx.AsyncClient(timeout=30.0, transport=transport)
        self.state = State(clock)
        self.operations = Operations()
        self.media = MediaImages(self.operations)
        self.logins = Logins(self.operations, public_url=config.hub.public_url, clock=clock)
        self.clients = Clients(ClientRows(self._db), clock)
        self.pairing = Pairing(clock)
        rows = ConnectionRows(self._db, clock)
        self.channels = Channels()
        self.video = VideoRegistry(self.operations)
        self.routes = PluginRoutes(plugins)
        self._supervisor = Supervisor(
            state=self.state,
            operations=self.operations,
            http=self._http,
            database=self._db,
            save_settings=rows.save_settings,
            channels=self.channels,
            video=self.video,
            routes=self.routes,
            files=paths.runtime_dir / "processes",
            locale=config.hub.locale,
            processes=processes,
        )
        self._supervisor.on_change(lambda _: self._settle())
        self.connections = Connections(
            plugins=plugins,
            rows=rows,
            supervisor=self._supervisor,
            operations=self.operations,
            state=self.state,
            config=config.plugins,
            processes=processes,
        )
        self._persister = Persister(self.state, LastStates(self._db), entity_types(plugins))
        self.uis = PluginUis(plugins, locate_ui)
        view = View(
            plugins=plugins,
            connections=self.connections,
            supervisor=self._supervisor,
            state=self.state,
            uis=self.uis,
        )
        add_admin_operations(
            self.operations,
            plugins=plugins,
            connections=self.connections,
            view=view,
            logins=self.logins,
            clients=self.clients,
            pairing=self.pairing,
        )
        pairing_channel = PairingChannel(self.pairing, self.channels)
        self.channels.register(PAIRING_CHANNEL, pairing_channel)
        self.channels.register(PING_CHANNEL, PingChannel())
        self.pairing.on_change(pairing_channel.changed)
        self.sessions = Sessions(
            view=view,
            operations=self.operations,
            clients=self.clients,
            channels=self.channels,
            version=importlib.metadata.version("shelter"),
            locale=config.hub.locale,
        )
        self.agent_store = AgentStore(self._db, clock)
        self.agent = Agent(
            operations=self.operations,
            toolbox=Toolbox(self.operations, self._supervisor),
            store=self.agent_store,
            state=self.state,
            settings=config.agent,
            llm=llm or _model(config, self._http),
            clock=clock,
            locale=config.hub.locale,
        )
        self.operations.add_kernel("agent", AgentOps(self.agent, self.agent_store, self.clients))
        self._agent_channel = AgentChannel(self.agent, self.agent_store)
        self.channels.register(AGENT_CHANNEL, self._agent_channel)
        self.state.on_change(self.sessions.state_changed)
        self.connections.on_change(self.sessions.changed)
        self.clients.on_revoke(self.sessions.revoked)

    def _settle(self) -> None:
        if self._supervisor.settled():
            self.video.settle()

    @asynccontextmanager
    async def running(self) -> AsyncGenerator[None]:
        """Run until the block exits, then stop every connection and save their states."""
        try:
            await self._db.prepare()
            await self.clients.load()
            await asyncio.to_thread(self.uis.load)
            # Before connections start, so a plugin's first value replaces the restored one.
            log.info("restored the last state of %d entities", await self._persister.restore())
            await self.connections.load()
            await self.connections.sweep_processes()
            self._settle()
            if not self.clients.owners_exist():
                log.warning(
                    "no owner paired yet: open the hub in a browser, then run "
                    "`shelter clients approve <code>`"
                )
            async with asyncio.TaskGroup() as tasks:
                persister = tasks.create_task(self._persister.run())
                supervisor = tasks.create_task(self._supervisor.run())
                sessions = tasks.create_task(self.sessions.run())
                agent = tasks.create_task(self._agent_channel.run())
                try:
                    yield
                finally:
                    sessions.cancel()
                    # Cancels its runs, which save as `cancelled`.
                    agent.cancel()
                    await asyncio.wait([agent])
                    # The last flush comes after the connections stop: `stop()` may set values.
                    supervisor.cancel()
                    await asyncio.wait([supervisor])
                    persister.cancel()
        finally:
            await self._http.aclose()
            await self._db.close()


def _model(config: Config, http: httpx.AsyncClient) -> LLM | None:
    """The model `[llm]` names; none until it names one and its key."""
    llm = config.llm
    if not llm.model or llm.api_key is None:
        return None
    return OpenAICompatible(
        http,
        base_url=llm.base_url,
        api_key=llm.api_key.get_secret_value(),
        model=llm.model,
        cache=llm.cache,
    )
