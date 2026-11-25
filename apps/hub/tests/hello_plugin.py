"""Tiny inline plugins for the operation tests: `hello` has lamps and doors, and `hello` and
`other` both have speakers of one interface. `keep_down` and `store_attic` give a test a
connection that does not run, on the real supervisor."""

import asyncio
from abc import abstractmethod
from pathlib import Path
from typing import Annotated

from pydantic import Field
from shelter.db import ConnectionRows, Database, LastStates, StoredConnection, StoredState
from shelter_core import (
    Caller,
    Connection,
    Entity,
    Event,
    NotFound,
    OneOf,
    Plugin,
    Range,
    Settings,
    State,
    Within,
    action,
    query,
)
from supervision import SupervisedHub


class HelloSettings(Settings):
    # Its start waits until it is cancelled: the connection never runs.
    hang: bool = False


class DoorState(State):
    locked: bool = True


class Knocked(Event, package="hello"):
    times: int


class Door(Entity[DoorState], package="hello", events=[Knocked]):
    def __init__(self, local_id: str, *, guests: bool = False) -> None:
        super().__init__(local_id, name=local_id.title(), guests=guests)
        self.calls: list[str] = []
        self.state = DoorState()

    @action("Unlock a door", confirm=True)
    async def unlock(self) -> None:
        self.calls.append("unlock")
        self.update(locked=False)

    @query("Whether a door is locked", guests=True)
    async def is_locked(self) -> bool:
        return self.state.locked


class LampState(State):
    on: bool = False
    effects: list[str] = Field(default_factory=list[str])
    color_temp_range: Range | None = None


class Lamp(Entity[LampState], package="hello"):
    def __init__(
        self,
        local_id: str,
        *,
        guests: bool = False,
        effects: list[str] | None = None,
        color_temp_range: Range | None = None,
    ) -> None:
        super().__init__(local_id, name=local_id.title(), guests=guests)
        self.calls: list[str] = []
        self.state = LampState(effects=effects or [], color_temp_range=color_temp_range)

    @action("Switch a lamp", guests=True)
    async def set(self, on: bool, effect: Annotated[str, OneOf("effects")] | None = None) -> str:
        self.calls.append(f"set {on} {effect}")
        return f"{self.id} {on}"

    @action("Change a lamp's white")
    async def set_white(self, kelvin: Annotated[int, Within("color_temp_range")]) -> None:
        self.calls.append(f"set_white {kelvin}")

    @action("Light a lamp while a door is open", guests=True)
    async def follow(self, door: Door) -> None:
        self.calls.append(f"follow {door.id} locked={await door.is_locked()}")

    @action("Take too long", timeout=0.01)
    async def slow(self) -> None:
        await asyncio.sleep(1)

    @action("Fail")
    async def fail(self) -> None:
        raise ValueError("bad state")

    @action("Fail on purpose")
    async def missing(self) -> None:
        raise NotFound("no such scene")

    @action("Time out inside")
    async def inner_timeout(self) -> None:
        raise TimeoutError

    async def blink(self, times: int) -> int:
        """Not on the wire; other plugins may still call it."""
        self.calls.append(f"blink {times}")
        return times

    async def linger(self) -> None:
        await asyncio.sleep(1)

    def brightest(self) -> str:
        return f"{self.local_id} at full"

    def broken(self) -> str:
        raise ValueError("cracked")

    @property
    def effect_count(self) -> int:
        return len(self.state.effects)

    @property
    def fragile(self) -> int:
        raise ValueError("cracked")


class SpeakerState(State):
    volume: int = 0


class Muted(Event, package="audio"):
    pass


class Speaker(Entity[SpeakerState], package="audio", events=[Muted]):
    @action("Set a speaker's volume", guests=True)
    @abstractmethod
    async def set_volume(self, level: int) -> None: ...

    @action("Mute a speaker")
    async def mute(self) -> None:
        await self.set_volume(0)


class Radio(Speaker, package="hello"):
    def __init__(self, local_id: str, *, guests: bool = False) -> None:
        super().__init__(local_id, name=local_id.title(), guests=guests)
        self.calls: list[str] = []
        self.state = SpeakerState()

    async def set_volume(self, level: int) -> None:
        self.calls.append(f"radio volume {level}")
        self.update(volume=level)


class Tower(Speaker, package="other"):
    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name=local_id.title())
        self.calls: list[str] = []
        self.state = SpeakerState()

    async def set_volume(self, level: int) -> None:
        self.calls.append(f"tower volume {level}")


class Hello(Connection[HelloSettings]):
    async def start(self) -> None:
        if self.settings.hang:
            await asyncio.Event().wait()

    @query("Scan the network")
    async def scan(self, seconds: int = 1) -> list[str]:
        return [self.id, str(seconds)]

    @query("Say who asks", guests=True)
    async def asker(self, caller: Caller) -> str:
        return f"{caller.role} {caller.name} {caller.client}"


class Other(Connection[HelloSettings]):
    async def start(self) -> None:
        if self.settings.hang:
            await asyncio.Event().wait()


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp, Door, Radio], guidance="Lamps dim.")
OTHER = Plugin("other", "Other", Other, types=[Tower])
PLUGINS = [HELLO, OTHER]


async def keep_down(hub: SupervisedHub, connection: str) -> None:
    """Stop a running connection. It stays enabled, but its next start hangs."""
    await hub.supervisor.change(connection, {"hang": True})


async def store_attic(tmp_path: Path) -> None:
    """Before the hub starts: the connection `attic`, whose start hangs, and the last state
    of its lamp `bulb`. The hub restores the bulb, and the attic never runs."""
    database = await Database.open(tmp_path / "shelter.db")
    try:
        attic = StoredConnection("attic", "hello", enabled=True, settings={"hang": True}, guests={})
        await ConnectionRows(database, lambda: 1.0).add(attic)
        value = LampState().model_dump(mode="json")
        bulb = StoredState("attic.bulb", "Bulb", Lamp.types, guests=False, value=value, at=1.0)
        await LastStates(database).save([bulb])
    finally:
        await database.close()
