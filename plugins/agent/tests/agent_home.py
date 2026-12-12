import asyncio
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

from pydantic import JsonValue
from scripted_model import Scripted
from shelter_agent.agent import Agent
from shelter_agent.connection import Assistant
from shelter_agent.events import AgentEvent
from shelter_agent.llm import LLM
from shelter_agent.run import Ask
from shelter_agent.store import AgentStore
from shelter_core import (
    Caller,
    Connection,
    Entity,
    InvalidArguments,
    Percent,
    Plugin,
    Role,
    Settings,
    State,
    Value,
    action,
)
from shelter_media import (
    Command,
    Cursor,
    ItemId,
    Library,
    LibraryState,
    MediaItem,
    MediaPage,
    MediaSort,
    Playable,
    Player,
    PlayerState,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    Track,
    TrackKind,
)
from supervision import SupervisedHub, supervising

WAIT = 2.0


class LightState(State):
    on: bool
    brightness: int = 100


class Light(Entity[LightState], package="home"):
    def __init__(self, local_id: str, name: str, *, on: bool, guests: bool = False) -> None:
        super().__init__(local_id, name=name, guests=guests)
        self.state = LightState(on=on)

    @action("Change a light.", guests=True)
    async def set(self, brightness: int | None = None) -> None:
        if brightness is not None:
            self.update(brightness=brightness, on=brightness > 0)


class Home(Connection[Settings]):
    async def start(self) -> None:
        self.reboots = 0
        self.add(Light("living", "Living room", on=True, guests=True))
        self.add(Light("bedroom", "Bedroom", on=False))

    @action("Restart a light.", confirm=True)
    async def reboot(self, light: Light) -> str:
        self.reboots += 1
        return "rebooted"


HOME = Plugin("home", "Home", Home, types=[Light], guidance="Lights are dimmable.")

ALIEN = MediaItem(id="cinema.library:alien", source="cinema.library", kind="movie", title="Alien")


class Screen(Player[PlayerState], package="cinema", type_name="player"):
    async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None:
        assert item == ALIEN.id
        self.state = PlayerState(state="playing", item=ALIEN)

    async def control(self, command: Command) -> None:
        pass

    async def seek(self, position: float) -> None:
        pass

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None:
        pass

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None:
        pass


class Shelf(Library[LibraryState], package="cinema", type_name="library"):
    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=self.id, items=())

    async def search(
        self,
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage:
        return MediaPage(source=self.id, items=(ALIEN,))

    async def stream(self, request: StreamRequest) -> Stream:
        raise InvalidArguments(f"{self.name} plays on its own players only")


class Cinema(Connection[Settings]):
    async def start(self) -> None:
        screen = self.add(Screen("tv", name="TV", guests=True))
        screen.state = PlayerState(state="idle")
        shelf = self.add(Shelf("library", name="Library", guests=True))
        shelf.state = LibraryState()


CINEMA = Plugin("cinema", "Cinema", Cinema, types=[Screen, Shelf])


class Hour(Value):
    time: str
    precip_mm: float


class Day(Value):
    date: str
    max: float
    min: float


class ForecastState(State):
    hourly: list[Hour]
    daily: list[Day]


class Forecast(Entity[ForecastState], package="weather"):
    pass


WEEK = 7


def forecast(hours: int) -> ForecastState:
    return ForecastState(
        hourly=[
            Hour(time=f"2026-11-21T{h % 24:02}:00", precip_mm=2.5 if h == 15 else 0.0)
            for h in range(hours)
        ],
        daily=[Day(date=f"2026-11-{21 + d}", max=18.0 + d, min=11.0) for d in range(WEEK)],
    )


class Sky(Connection[Settings]):
    async def start(self) -> None:
        self.add(Forecast("home", name="Home")).state = forecast(24)


WEATHER = Plugin("weather", "Weather", Sky, types=[Forecast])


def ask(text: str, role: Role = "owner") -> Ask:
    return Ask(client="phone", name=f"{role}'s phone", role=role, text=text)


@dataclass(slots=True)
class Person:
    """The asking client at the run's relay: it keeps every event and answers each
    confirmation with the next of `answers`, waiting for one when there is none yet."""

    answers: asyncio.Queue[bool] = field(default_factory=asyncio.Queue[bool])
    events: list[AgentEvent] = field(default_factory=list[AgentEvent])
    asked: asyncio.Event = field(default_factory=asyncio.Event)

    @classmethod
    def answering(cls, *answers: bool) -> "Person":
        person = cls()
        for answer in answers:
            person.answers.put_nowait(answer)
        return person

    def emit(self, event: AgentEvent) -> None:
        self.events.append(event)

    async def confirm(self, event: AgentEvent) -> bool:
        self.events.append(event)
        self.asked.set()
        return await self.answers.get()

    async def until_asked(self) -> None:
        async with asyncio.timeout(WAIT):
            await self.asked.wait()


def scripted(model: Scripted) -> Plugin:
    class ScriptedAssistant(Assistant):
        def model(self) -> LLM | None:
            return model

    return Plugin("agent", "Assistant", ScriptedAssistant)


@dataclass(frozen=True, slots=True)
class Rig:
    hub: SupervisedHub
    model: Scripted

    @property
    def agent(self) -> Agent:
        return self.hub.running("agent", Assistant).agent

    @property
    def store(self) -> AgentStore:
        return self.hub.running("agent", Assistant).agent_store

    def value(self, entity: str) -> State | None:
        state = self.hub.registry.state(entity)
        return None if state is None else state.value


@asynccontextmanager
async def serve(tmp_path: Path, **settings: JsonValue) -> AsyncGenerator[Rig]:
    """A hub with the home, the cinema, the weather and an agent connection with
    `settings`, each running."""
    model = Scripted()
    async with supervising(tmp_path, [HOME, CINEMA, WEATHER, scripted(model)]) as hub:
        for plugin in ("home", "cinema", "weather"):
            await hub.supervisor.add(plugin, {})
        await hub.supervisor.add("agent", settings)
        for connection in ("home", "cinema", "weather", "agent"):
            await hub.until_status(connection, "running")
        yield Rig(hub, model)
