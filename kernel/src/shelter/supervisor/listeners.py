"""Who hears of a change to a connection."""

import logging
from collections.abc import Callable

log = logging.getLogger(__name__)


class ConnectionListeners:
    def __init__(self) -> None:
        self._listeners: list[Callable[[str], None]] = []

    def add(self, listener: Callable[[str], None]) -> Callable[[], None]:
        """Returns the remover."""
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    def changed(self, connection: str) -> None:
        """One failing listener does not keep the change from the others."""
        for listener in list(self._listeners):
            try:
                listener(connection)
            except Exception:
                log.exception("connection listener failed on %s", connection)
