import asyncio

from pydantic import Field
from shelter_core import OperationFailed, OperationTimeout, Value

from shelter_zigbee.bridge import Bridge, logged_error, read_state

ONLINE = "online"
# Zigbee2MQTT starts its adapter again, which may take half a minute.
RESTART_TIMEOUT = 90.0
RESTARTS = "Zigbee2MQTT restarts"


class Status(Value):
    """Zigbee2MQTT's own status. The connection's link to the broker shows in its health,
    not here."""

    online: bool = Field(description="Zigbee2MQTT's bridge/state is online")
    problem: str | None = Field(description="Why Zigbee2MQTT is not online, or that it restarts")
    restart_required: bool = Field(description="A changed option waits for Zigbee2MQTT to restart")
    restarting: bool = Field(description="The restart action runs")
    coordinator: str | None = Field(
        description="The coordinator's IEEE address, which no device or group may be named"
    )


class Zigbee2mqtt:
    def __init__(self) -> None:
        self._state: str | None = None
        self._last_error: str | None = None
        # While a restart runs: set once Zigbee2MQTT went down, came back online, and its
        # bridge published a new bridge/info (whose restart_required is then current).
        self._back: asyncio.Event | None = None
        self._went_down = False
        self._online_again = False

    def stated(self, payload: bytes) -> None:
        """A `bridge/state` message."""
        self._state = read_state(payload)
        if self._state == ONLINE:
            self._last_error = None
        if self._back is None:
            return
        if self._state != ONLINE:
            self._went_down = True
            self._online_again = False
        elif self._went_down:
            self._online_again = True

    def informed(self) -> None:
        """A `bridge/info` message: Zigbee2MQTT's bridge runs."""
        if self._back is not None and self._online_again:
            self._back.set()

    def logged(self, payload: bytes) -> None:
        """A `bridge/logging` message."""
        if (error := logged_error(payload)) is not None:
            self._last_error = error

    def problem(self) -> str | None:
        if self._back is not None:
            return RESTARTS
        if self._state == ONLINE:
            return None
        state = self._state or "not online yet"
        why = f": {self._last_error}" if self._last_error else ""
        return f"Zigbee2MQTT is {state}{why}"

    def status(self, *, restart_required: bool, coordinator: str | None) -> Status:
        """`coordinator`: the coordinator's IEEE address, once `bridge/devices` has named it."""
        return Status(
            online=self._state == ONLINE,
            problem=self.problem(),
            restart_required=restart_required,
            restarting=self._back is not None,
            coordinator=coordinator,
        )

    async def restart(self, bridge: Bridge) -> None:
        """Zigbee2MQTT answers the request first and then goes offline; it is online again
        once it reaches the broker, and publishes `bridge/info` once its bridge has started."""
        if self._back is not None:
            raise OperationFailed("Zigbee2MQTT restarts already")
        if self._state != ONLINE:
            raise OperationFailed("Zigbee2MQTT is not online, so it cannot take a restart")
        self._back = asyncio.Event()
        self._went_down = False
        self._online_again = False
        try:
            async with asyncio.timeout(RESTART_TIMEOUT):
                await bridge.request("restart", {})
                await self._back.wait()
        except TimeoutError:
            raise OperationTimeout(
                f"Zigbee2MQTT did not come back within {RESTART_TIMEOUT:g} s"
            ) from None
        finally:
            self._back = None
