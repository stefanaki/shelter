from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import httpx
from shelter_core import Clients, Entity, Plugin, State

from shelter.channels import Channels
from shelter.config import HubSettings
from shelter.db import ConnectionRows, Database, LastStates, Stores
from shelter.operations import InFlight, Operations, Proxies
from shelter.processes import NoProcesses, ProcessRunner
from shelter.registry import Persister, Registry
from shelter.routes import Routes
from shelter.supervisor import HEALTH_EVERY, Backoff, HostParts, Roster, Supervisor
from shelter.uis import PluginUis, UiLocator, find_ui


@dataclass(frozen=True, slots=True)
class Assembled:
    """The parts that run the connections and reach into them."""

    supervisor: Supervisor
    operations: Operations
    routes: Routes
    channels: Channels
    uis: PluginUis
    proxies: Proxies
    in_flight: InFlight


def assemble(
    plugins: Sequence[Plugin],
    database: Database,
    registry: Registry,
    clients: Clients,
    http: httpx.AsyncClient,
    *,
    clock: Callable[[], float],
    hub: HubSettings,
    processes_dir: Path,
    processes_data_dir: Path,
    runner: ProcessRunner | None = None,
    backoff: Backoff | None = None,
    locate_ui: UiLocator = find_ui,
    health_every: float = HEALTH_EVERY,
) -> Assembled:
    """Built without I/O. Connections call operations and operations call connections: the
    roster, which the supervisor writes and operations and routes read, is what lets each be
    built without the other. Without a `runner` the hub runs no processes."""
    roster = Roster()
    in_flight = InFlight()
    proxies = Proxies(registry, in_flight)
    operations = Operations(plugins, registry, roster, proxies, in_flight)
    routes = Routes(roster, in_flight)
    channels = Channels()
    uis = PluginUis(plugins, locate_ui)
    host = HostParts(
        registry=registry,
        proxies=proxies,
        operations=operations,
        in_flight=in_flight,
        channels=channels,
        routes=routes,
        clients=clients,
        stores=Stores(database, clock),
        http=http,
        runner=runner or NoProcesses(),
        processes_dir=processes_dir,
        processes_data_dir=processes_data_dir,
        locale=hub.locale,
        public_url=hub.public_url,
    )
    types: dict[str, type[Entity[State]]] = {
        cls.type_id: cls for plugin in plugins for cls in plugin.types
    }
    supervisor = Supervisor(
        plugins,
        ConnectionRows(database, clock),
        registry,
        roster,
        host,
        Persister(registry, LastStates(database), types),
        uis,
        backoff=backoff,
        health_every=health_every,
    )
    return Assembled(supervisor, operations, routes, channels, uis, proxies, in_flight)
