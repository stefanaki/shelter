from collections.abc import Mapping

from shelter_core import Connection, Settings

from shelter.supervisor.supervised import Supervised


class Roster:
    """Every connection the hub knows, and the ones under supervision. The supervisor writes
    it; operations and routes read it as their `Connections`, so they are built without a
    supervisor."""

    def __init__(self) -> None:
        # Connection id -> plugin id, of every stored connection, in the order they were
        # added.
        self._plugins: dict[str, str] = {}
        # Connection id -> its name as a person reads it.
        self._names: dict[str, str] = {}
        self._supervised: dict[str, Supervised] = {}

    # `shelter.operations.Connections`.

    def plugins(self) -> Mapping[str, str]:
        return dict(self._plugins)

    def names(self) -> Mapping[str, str]:
        return dict(self._names)

    def active(self) -> list[str]:
        supervised = [self._supervised[c] for c in self._plugins if c in self._supervised]
        running = [s.id for s in supervised if s.status == "running"]
        starting = sorted((s for s in supervised if s.status == "starting"), key=lambda s: s.began)
        return running + [s.id for s in starting]

    def running(self, connection: str) -> Connection[Settings] | None:
        supervised = self._supervised.get(connection)
        return None if supervised is None else supervised.running()

    # The supervisor's.

    def plugin(self, connection: str) -> str | None:
        return self._plugins.get(connection)

    def add(self, connection: str, plugin: str, name: str) -> None:
        self._plugins[connection] = plugin
        self._names[connection] = name

    def rename(self, connection: str, name: str) -> None:
        self._names[connection] = name

    def remove(self, connection: str) -> str:
        """Returns its plugin's id."""
        self._names.pop(connection, None)
        return self._plugins.pop(connection)

    def supervised(self, connection: str) -> Supervised | None:
        return self._supervised.get(connection)

    def every_supervised(self) -> list[Supervised]:
        return list(self._supervised.values())

    def supervise(self, supervised: Supervised) -> None:
        assert supervised.id not in self._supervised, f"{supervised.id} runs already"
        self._supervised[supervised.id] = supervised

    def release(self, supervised: Supervised) -> bool:
        """Its task has ended. False when another attempt has taken its place."""
        if self._supervised.get(supervised.id) is not supervised:
            return False
        del self._supervised[supervised.id]
        return True
