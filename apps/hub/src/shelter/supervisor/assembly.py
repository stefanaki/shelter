"""The parts the supervisor builds and shares: the operations, the routes, the channels, the
plugins' UIs, every connection's host parts and the persister."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import httpx
from shelter_core import Clients, Entity, Plugin, State

from shelter.channels import Channels
from shelter.config import HubSettings
from shelter.db import Database, LastStates, Stores
from shelter.operations import Connections, Operations, Proxies
from shelter.processes import ProcessRunner
from shelter.registry import Persister, Registry
from shelter.routes import Routes
from shelter.supervisor.host import HostParts
from shelter.uis import PluginUis, UiLocator


@dataclass(frozen=True, slots=True)
class SupervisorParts:
    operations: Operations
    routes: Routes
    channels: Channels
    uis: PluginUis
    host: HostParts
    persister: Persister


def assemble(
    plugins: Sequence[Plugin],
    connections: Connections,
    database: Database,
    registry: Registry,
    clients: Clients,
    http: httpx.AsyncClient,
    *,
    clock: Callable[[], float],
    hub: HubSettings,
    processes_dir: Path,
    processes_data_dir: Path,
    runner: ProcessRunner,
    locate_ui: UiLocator,
) -> SupervisorParts:
    proxies = Proxies(registry)
    operations = Operations(plugins, registry, connections, proxies)
    routes = Routes(connections)
    channels = Channels()
    host = HostParts(
        registry=registry,
        proxies=proxies,
        operations=operations,
        channels=channels,
        routes=routes,
        clients=clients,
        stores=Stores(database, clock),
        http=http,
        runner=runner,
        processes_dir=processes_dir,
        processes_data_dir=processes_data_dir,
        locale=hub.locale,
        public_url=hub.public_url,
    )
    types: dict[str, type[Entity[State]]] = {
        cls.type_id: cls for plugin in plugins for cls in plugin.types
    }
    persister = Persister(registry, LastStates(database), types)
    return SupervisorParts(
        operations, routes, channels, PluginUis(plugins, locate_ui), host, persister
    )
