import importlib.metadata
import logging
import time
from collections.abc import AsyncGenerator, Callable, Sequence
from contextlib import asynccontextmanager

import httpx
from shelter_core import Plugin

from shelter.admin import add_admin_operations
from shelter.assembly import assemble
from shelter.auth import PairedClients, Pairing
from shelter.channels import add_hub_channels
from shelter.config import Config, Paths
from shelter.db import ClientRows, Database
from shelter.processes import ProcessRunner
from shelter.registry import Registry
from shelter.sessions import Sessions, View
from shelter.uis import UiLocator, find_ui

log = logging.getLogger(__name__)


class Hub:
    """The parts are built here without I/O, so routes can take them before the hub runs.
    `running` opens the database, loads what is stored and runs the background work.
    Without a `runner` the hub runs no processes: a connection that needs one fails to
    start."""

    def __init__(
        self,
        *,
        config: Config,
        paths: Paths,
        plugins: Sequence[Plugin],
        clock: Callable[[], float] = time.time,
        locate_ui: UiLocator = find_ui,
        transport: httpx.AsyncBaseTransport | None = None,
        runner: ProcessRunner | None = None,
    ) -> None:
        self.config = config
        self.paths = paths
        self._database = Database(paths.database)
        # Plugins bound each call with `asyncio.timeout`; this only bounds a stuck socket.
        # `transport` replaces the network, for tests of plugins against their services.
        self._http = httpx.AsyncClient(timeout=30.0, transport=transport)
        self.registry = Registry(clock)
        self.clients = PairedClients(ClientRows(self._database), clock)
        self.pairing = Pairing(clock)
        built = assemble(
            plugins,
            self._database,
            self.registry,
            self.clients,
            self._http,
            clock=clock,
            hub=config.hub,
            processes_dir=paths.processes_dir,
            processes_data_dir=paths.processes_data_dir,
            runner=runner,
            locate_ui=locate_ui,
        )
        self.supervisor = built.supervisor
        self.operations = built.operations
        self.routes = built.routes
        self.channels = built.channels
        self.uis = built.uis
        self.proxies = built.proxies
        view = View(
            plugins=plugins,
            supervisor=self.supervisor,
            registry=self.registry,
            uis=self.uis,
        )
        add_admin_operations(self.operations, self.supervisor, view, self.clients, self.pairing)
        add_hub_channels(self.channels, self.pairing)
        self.sessions = Sessions(
            view=view,
            supervisor=self.supervisor,
            operations=self.operations,
            channels=self.channels,
            registry=self.registry,
            clients=self.clients,
            version=importlib.metadata.version("shelter"),
            locale=config.hub.locale,
        )

    @asynccontextmanager
    async def running(self) -> AsyncGenerator[None]:
        """Run until the block exits, then stop every connection and save their states."""
        try:
            await self._database.prepare()
            await self.clients.load()
            # The sessions stop first, so no client hears of each connection stopping.
            async with self.supervisor.supervising(), self.sessions.running():
                if not self.clients.owners_exist():
                    log.warning(
                        "no owner paired yet: open the hub in a browser, then run "
                        "`shelter clients approve <code>`"
                    )
                yield
        finally:
            await self._http.aclose()
            await self._database.close()
