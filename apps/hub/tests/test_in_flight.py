import asyncio
from pathlib import Path

import pytest
from shelter.operations import InFlight
from shelter_core import (
    Connection,
    ConnectionHost,
    ConnectionUnavailable,
    Entity,
    OperationTimeout,
    Plugin,
    RouteRequest,
    RouteResponse,
    Settings,
    State,
    action,
    query,
)
from supervision import OWNER, SupervisedHub, supervising


class Waits:
    """What a call that never returns of its own leaves behind."""

    def __init__(self) -> None:
        self.waiting = asyncio.Event()
        self.ended: list[str] = []

    async def wait(self, what: str) -> None:
        self.waiting.set()
        try:
            await asyncio.Event().wait()
        finally:
            self.ended.append(what)


class Gate(Entity[State], package="yard"):
    def __init__(self, local_id: str, waits: Waits) -> None:
        super().__init__(local_id, name=local_id.title())
        self._waits = waits
        self.state = State()

    @action("Hold a gate open until told", timeout=5)
    async def hold(self) -> None:
        await self._waits.wait("hold")

    @action("Hold a gate open for a moment", timeout=0.01)
    async def hold_briefly(self) -> None:
        await self._waits.wait("hold_briefly")

    @query("Whether a gate is there")
    async def there(self) -> bool:
        return True

    async def watch(self) -> None:
        """No operation: another connection calls it through a proxy."""
        await self._waits.wait("watch")


class Yard(Connection[Settings]):
    def __init__(self, host: ConnectionHost[Settings]) -> None:
        super().__init__(host)
        self.waits = Waits()
        self.route("wait", self._wait)

    async def start(self) -> None:
        self.add(Gate("gate", self.waits))

    @action("Sweep the yard until told", timeout=5)
    async def sweep(self) -> None:
        await self.waits.wait("sweep")

    async def _wait(self, request: RouteRequest) -> RouteResponse:
        await self.waits.wait("route")
        return RouteResponse(body=b"")


YARD = Plugin("yard", "Yard", Yard, types=[Gate])


async def under_way(hub: SupervisedHub, yard: Yard, what: str) -> asyncio.Task[object]:
    """A call into `yard` that has begun and waits."""
    if what == "route":
        found = hub.routes.find("yard", ["wait"])
        call = hub.routes.serve(found, OWNER, query="", headers={})
    elif what == "watch":
        shed = await hub.start("yard", "shed", Yard)
        call = shed.hub.get(Gate, "yard.gate").watch()
    elif what == "sweep":
        call = hub.call("yard", "yard.sweep")
    else:
        call = hub.call("yard.gate", f"yard.gate.{what}")
    task: asyncio.Task[object] = asyncio.ensure_future(call)
    async with asyncio.timeout(1):
        await yard.waits.waiting.wait()
    return task


@pytest.mark.parametrize("what", ["hold", "sweep", "watch", "route"])
async def test_a_call_under_way_ends_when_its_connection_stops(tmp_path: Path, what: str) -> None:
    async with supervising(tmp_path, [YARD]) as hub:
        yard = await hub.start("yard", "yard", Yard)
        call = await under_way(hub, yard, what)

        await hub.supervisor.set_enabled("yard", False)

        # It has ended by the time the stop returns, so none runs on in a stopped connection.
        assert yard.waits.ended == [what]
        with pytest.raises(ConnectionUnavailable, match="yard"):
            await call


async def test_a_call_under_way_ends_when_its_connection_restarts(tmp_path: Path) -> None:
    async with supervising(tmp_path, [YARD]) as hub:
        yard = await hub.start("yard", "yard", Yard)
        call = await under_way(hub, yard, "hold")

        await hub.supervisor.change("yard", {})
        await hub.until_status("yard", "running")

        with pytest.raises(ConnectionUnavailable, match="yard"):
            await call
        assert await hub.call("yard.gate", "yard.gate.there") is True


async def test_a_call_into_another_connection_goes_on(tmp_path: Path) -> None:
    async with supervising(tmp_path, [YARD]) as hub:
        yard = await hub.start("yard", "yard", Yard)
        await hub.start("yard", "shed", Yard)
        call = await under_way(hub, yard, "hold")

        await hub.supervisor.set_enabled("shed", False)
        await asyncio.sleep(0.02)

        assert not call.done()
        call.cancel()


async def test_a_cancelled_caller_stays_cancelled(tmp_path: Path) -> None:
    async with supervising(tmp_path, [YARD]) as hub:
        yard = await hub.start("yard", "yard", Yard)
        call = await under_way(hub, yard, "hold")

        call.cancel()

        with pytest.raises(asyncio.CancelledError):
            await call
        assert yard.waits.ended == ["hold"]


async def test_an_operation_s_deadline_is_still_a_timeout(tmp_path: Path) -> None:
    async with supervising(tmp_path, [YARD]) as hub:
        yard = await hub.start("yard", "yard", Yard)

        with pytest.raises(OperationTimeout, match="hold_briefly"):
            await hub.call("yard.gate", "yard.gate.hold_briefly")
        assert yard.waits.ended == ["hold_briefly"]


async def test_a_stopped_connection_takes_no_call_until_it_starts_again() -> None:
    in_flight = InFlight()
    ran: list[str] = []

    async def call(name: str) -> str:
        ran.append(name)
        return name

    async with in_flight.holding():
        await in_flight.stopped("yard")
        with pytest.raises(ConnectionUnavailable, match="yard"):
            await in_flight.run("yard", call("refused"))
        assert await in_flight.run("shed", call("other")) == "other"

        in_flight.started("yard")
        assert await in_flight.run("yard", call("taken")) == "taken"
    assert ran == ["other", "taken"]


async def test_no_call_runs_outside_the_block_that_holds_them() -> None:
    in_flight = InFlight()
    ran: list[str] = []

    async def call() -> None:
        ran.append("ran")

    with pytest.raises(ConnectionUnavailable, match="yard"):
        await in_flight.run("yard", call())
    async with in_flight.holding():
        await in_flight.run("yard", call())
    with pytest.raises(ConnectionUnavailable, match="yard"):
        await in_flight.run("yard", call())
    assert ran == ["ran"]


async def test_a_call_that_fails_leaves_the_others_running() -> None:
    in_flight = InFlight()
    release = asyncio.Event()

    async def wait() -> str:
        await release.wait()
        return "done"

    async def fail() -> None:
        raise ValueError("bad state")

    async with in_flight.holding():
        waiting = asyncio.ensure_future(in_flight.run("yard", wait()))
        await asyncio.sleep(0)
        with pytest.raises(ValueError, match="bad state"):
            await in_flight.run("yard", fail())
        release.set()
        assert await waiting == "done"


async def test_a_call_that_fails_raises_its_own_error() -> None:
    async def fail() -> None:
        raise ValueError("bad state")

    in_flight = InFlight()
    async with in_flight.holding():
        with pytest.raises(ValueError, match="bad state"):
            await in_flight.run("yard", fail())
