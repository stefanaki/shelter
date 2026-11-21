"""The agent's loop: a scripted model at the `LLM` seam drives real operations (§5.8)."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import pytest
from scripted import Scripted, calls, say
from shelter.agent import (
    Agent,
    AgentEvent,
    Ask,
    Message,
    SystemMessage,
    ToolMessage,
    UserMessage,
)
from shelter.config import AgentSettings, Config, Paths
from shelter.hub import Hub
from shelter_core import (
    Connection,
    ConnectionUnavailable,
    EntityType,
    PermissionDenied,
    Plugin,
    Ref,
    Role,
    Settings,
    Value,
    action,
    media,
)
from shelter_core.media import MediaItem, MediaPage, MediaPlayer, MediaSource

WAIT = 5.0


class Light(EntityType):
    on: bool
    brightness: int = 100


class NoSettings(Settings):
    pass


class Home(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("living", Light, "Living room", guests=True).set(Light(on=True))
        self.entities.add("bedroom", Light, "Bedroom").set(Light(on=False))
        self.reboots = 0

    @action("Change a light.", guests=True)
    async def set_light(self, light: Ref[Light], brightness: int | None = None) -> None:
        if brightness is not None:
            self.entities[light.local_id].update(brightness=brightness, on=brightness > 0)

    @action("Restart a light.", confirm=True)
    async def reboot(self, light: Ref[Light]) -> str:
        self.reboots += 1
        return "rebooted"


HOME = Plugin("home", "Home", Home, types=[Light], guidance="Lights are dimmable.")

ALIEN = MediaItem(id="cinema.library:alien", source="cinema.library", kind="movie", title="Alien")


class Cinema(Connection[NoSettings], media.Player, media.Source):
    async def start(self) -> None:
        self.entities.add("tv", MediaPlayer, "TV", guests=True).set(MediaPlayer(state="idle"))
        self.entities.add("library", MediaSource, "Library", guests=True).set(MediaSource())

    async def play(self, player: Ref[MediaPlayer], item: media.ItemId, resume: bool = True) -> None:
        assert item == ALIEN.id
        self.entities[player.local_id].set(MediaPlayer(state="playing", item=ALIEN))

    async def control(self, player: Ref[MediaPlayer], command: media.Command) -> None:
        pass

    async def seek(self, player: Ref[MediaPlayer], position: media.Position) -> None:
        pass

    async def volume(
        self, player: Ref[MediaPlayer], level: int | None = None, muted: bool | None = None
    ) -> None:
        pass

    async def select_track(
        self, player: Ref[MediaPlayer], kind: media.TrackKind, track: media.Track | None = None
    ) -> None:
        pass

    async def browse(
        self,
        source: Ref[MediaSource],
        node: media.ItemId | None = None,
        cursor: media.Cursor | None = None,
        sort: media.MediaSort | None = None,
        unwatched: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self, source: Ref[MediaSource], query: media.SearchText, cursor: media.Cursor | None = None
    ) -> MediaPage:
        return MediaPage(source=source.id, items=(ALIEN,))


CINEMA = Plugin("cinema", "Cinema", Cinema)


class Hour(Value):
    time: str
    precip_mm: float


class Forecast(EntityType):
    hourly: list[Hour]


def forecast(hours: int) -> Forecast:
    return Forecast(
        hourly=[
            Hour(time=f"2026-11-21T{h % 24:02}:00", precip_mm=2.5 if h == 15 else 0.0)
            for h in range(hours)
        ]
    )


class Sky(Connection[NoSettings]):
    async def start(self) -> None:
        self.entities.add("home", Forecast, "Home").set(forecast(24))


WEATHER = Plugin("weather", "Weather", Sky, types=[Forecast])


def ask(text: str, role: Role = "owner") -> Ask:
    return Ask(client="phone", name=f"{role}'s phone", role=role, text=text)


class Rig:
    def __init__(self, hub: Hub, model: Scripted) -> None:
        self.hub = hub
        self.model = model

    @property
    def agent(self) -> Agent:
        return self.hub.agent

    def value(self, entity: str) -> EntityType | None:
        state = self.hub.state.get(entity)
        return None if state is None else state.value


async def open_home(tmp_path: Path, agent: AgentSettings | None = None) -> AsyncIterator[Rig]:
    model = Scripted()
    hub = Hub(
        config=Config(agent=agent or AgentSettings()),
        paths=Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run"),
        plugins=[HOME, CINEMA, WEATHER],
        llm=model,
    )
    async with hub.running():
        for plugin in ("home", "cinema", "weather"):
            await hub.connections.add(plugin, {})
        async with asyncio.timeout(WAIT):
            for plugin in ("home", "cinema", "weather"):
                while (await hub.connections.get(plugin)).status != "running":  # noqa: ASYNC110
                    await asyncio.sleep(0.01)
        yield Rig(hub, model)


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Rig]:
    async for opened in open_home(tmp_path):
        yield opened


async def test_a_request_loads_a_plugin_s_tools_and_runs_media_and_a_light(home: Rig) -> None:
    home.model.add(
        calls(("load_tools", {"plugin": "home"})),
        calls(("media_search", {"source": "cinema.library", "query": "Alien"})),
        calls(
            ("media_play", {"player": "cinema.tv", "item": ALIEN.id}),
            ("home_set_light", {"light": "home.living", "brightness": 25}),
        ),
        say("Playing Alien with the lights dimmed."),
    )
    events: list[AgentEvent] = []

    run = await home.agent.run(ask("play a movie and dim the lights"), events.append)

    first = home.model.tools(0)
    assert {"media_play", "media_search", "load_tools", "show", "remember"} <= set(first)
    assert "home_set_light" not in first
    assert "Lights are dimmable." not in home.model.system(0)
    assert "home_set_light" in home.model.tools(1)
    assert "Lights are dimmable." in home.model.system(1)
    assert home.value("cinema.tv") == MediaPlayer(state="playing", item=ALIEN)
    assert home.value("home.living") == Light(on=True, brightness=25)
    snapshot = home.model.sent[3][0][-1].content
    assert '- cinema.tv: {"state":"playing","title":"Alien"}' in snapshot
    assert '- home.living: {"on":true,"brightness":25}' in snapshot
    assert run.outcome == "ok"
    assert run.reply == "Playing Alien with the lights dimmed."
    assert [(s.operation, s.status) for s in run.steps] == [
        ("load_tools", "ok"),
        ("media.search", "ok"),
        ("media.play", "ok"),
        ("home.set_light", "ok"),
    ]
    kinds = [e.event for e in events]
    assert (kinds[0], kinds[-1]) == ("started", "done")
    assert "text" in kinds
    saved = await home.hub.agent_store.session_runs(run.session)
    assert [r.id for r in saved] == [run.id]
    assert saved[0].steps == run.steps

    home.model.add(say("Done."))
    again = await home.agent.run(ask("a bit brighter"), events.append)

    assert again.session == run.session
    assert "home_set_light" in home.model.tools(4)
    assert "play a movie and dim the lights" in [
        m.content for m in home.model.sent[4][0] if m.role == "user"
    ]


def deciding(agent: Agent, approve: bool, events: list[AgentEvent]) -> Callable[[AgentEvent], None]:
    def emit(event: AgentEvent) -> None:
        events.append(event)
        if event.event == "confirm":
            assert event.call is not None
            loop = asyncio.get_running_loop()
            loop.call_soon(agent.decide, "phone", event.run, event.call, approve)

    return emit


async def test_an_operation_that_asks_first_waits_for_the_person(home: Rig) -> None:
    home.model.add(
        calls(("load_tools", {"plugin": "home"})),
        calls(("home_reboot", {"light": "home.living"})),
        say("Declined."),
        calls(("home_reboot", {"light": "home.living"})),
        say("Rebooted."),
    )
    events: list[AgentEvent] = []
    connection = home.hub.operations.running("home").instance
    assert isinstance(connection, Home)

    denied = await home.agent.run(ask("reboot the light"), deciding(home.agent, False, events))
    assert connection.reboots == 0
    assert denied.steps[-1].status == "denied"
    assert [e.operation for e in events if e.event == "confirm"] == ["home.reboot"]

    approved = await home.agent.run(ask("reboot it, really"), deciding(home.agent, True, events))
    assert connection.reboots == 1
    assert approved.steps[-1].status == "ok"
    assert approved.steps[-1].result == '"rebooted"'


async def test_a_guest_sees_and_shows_only_what_guests_may_see(tmp_path: Path) -> None:
    async for home in open_home(tmp_path, AgentSettings(guests=True)):
        home.model.add(
            calls(("show", {"entities": ["home.bedroom"]})),
            calls(("show", {"entities": ["home.living", "home.bedroom"]})),
            say("Here."),
        )
        events: list[AgentEvent] = []

        run = await home.agent.run(ask("show me the lights", role="guest"), events.append)

        system = home.model.system(0)
        assert "home.living" in system
        assert "home.bedroom" not in system
        snapshot = home.model.sent[0][0][-1]
        assert is_snapshot(snapshot)
        assert "home.living" in snapshot.content
        assert "home.bedroom" not in snapshot.content
        assert "remember" not in home.model.tools(0)
        assert [s.status for s in run.steps] == ["failed", "ok"]
        assert [s.entities for s in run.shown] == [["home.living"]]
        assert [e.entities for e in events if e.event == "show"] == [["home.living"]]


async def test_guests_are_refused_while_the_agent_is_for_owners(home: Rig) -> None:
    with pytest.raises(PermissionDenied):
        await home.agent.run(ask("hello", role="guest"), lambda _: None)


async def test_a_client_runs_one_request_at_a_time(home: Rig) -> None:
    started = asyncio.Event()

    def emit(event: AgentEvent) -> None:
        if event.event == "confirm":
            started.set()

    home.model.add(
        calls(("load_tools", {"plugin": "home"})), calls(("home_reboot", {"light": "home.living"}))
    )
    async with asyncio.TaskGroup() as tasks:
        first = tasks.create_task(home.agent.run(ask("reboot"), emit))
        await started.wait()
        with pytest.raises(ConnectionUnavailable):
            await home.agent.run(ask("again"), emit)
        first.cancel()
    assert (await home.hub.agent_store.runs(5))[0].outcome == "cancelled"


async def test_it_remembers_and_forgets_a_fact(home: Rig) -> None:
    home.model.add(
        calls(("remember", {"fact": "x" * 301})),
        calls(("remember", {"fact": "The person likes the lights dim."})),
        say("Noted."),
    )
    run = await home.agent.run(ask("remember that I like it dim"), lambda _: None)

    facts = await home.hub.agent_store.facts()
    assert [f.text for f in facts] == ["The person likes the lights dim."]
    assert facts[0].run == run.id
    assert [s.status for s in run.steps] == ["failed", "ok"]

    home.model.add(calls(("forget", {"fact": facts[0].id})), say("Forgotten."))
    await home.agent.run(ask("forget that"), lambda _: None)

    assert "The person likes the lights dim." in home.model.system(3)
    assert await home.hub.agent_store.facts() == []


async def test_a_guest_asking_while_the_agent_is_off_is_told_it_is_off(tmp_path: Path) -> None:
    async for home in open_home(tmp_path, AgentSettings(enabled=False, guests=True)):
        with pytest.raises(ConnectionUnavailable, match="switched off"):
            await home.agent.run(ask("hello", role="guest"), lambda _: None)


async def test_requests_stop_at_the_daily_limit(tmp_path: Path) -> None:
    async for home in open_home(tmp_path, AgentSettings(daily_runs=1)):
        home.model.add(say("Hi."))
        await home.agent.run(ask("hello"), lambda _: None)
        with pytest.raises(ConnectionUnavailable, match="daily limit"):
            await home.agent.run(ask("hello again"), lambda _: None)


async def test_tools_follow_the_entities_a_connection_adds(home: Rig) -> None:
    home.model.add(say("Hi."), say("Hi."))
    await home.agent.run(ask("hello"), lambda _: None)
    connection = home.hub.operations.running("home").instance
    assert isinstance(connection, Home)
    connection.entities.remove("living")
    connection.entities.remove("bedroom")
    await home.agent.run(ask("hello again"), lambda _: None)

    assert "load_tools" in home.model.tools(0)
    assert "load_tools" not in home.model.tools(1)


async def test_a_run_cancelled_again_while_it_saves_is_saved_before_it_ends(home: Rig) -> None:
    started = asyncio.Event()
    events: list[AgentEvent] = []

    def emit(event: AgentEvent) -> None:
        events.append(event)
        if event.event == "confirm":
            started.set()

    home.model.add(
        calls(("load_tools", {"plugin": "home"})), calls(("home_reboot", {"light": "home.living"}))
    )
    async with asyncio.TaskGroup() as tasks:
        run = tasks.create_task(home.agent.run(ask("reboot"), emit))
        await started.wait()
        run.cancel()
        await asyncio.sleep(0)
        # As a closed socket's run is cancelled again when the hub stops.
        run.cancel()
        await asyncio.wait([run])

    assert run.cancelled()
    assert [(e.event, e.outcome) for e in events[-1:]] == [("done", "cancelled")]
    assert (await home.hub.agent_store.runs(5))[0].outcome == "cancelled"


def is_snapshot(message: Message) -> bool:
    return isinstance(message, UserMessage) and message.content.startswith("Home right now")


def tool_results(messages: list[Message]) -> list[str]:
    return [m.content for m in messages if isinstance(m, ToolMessage)]


async def test_state_returns_a_full_value_and_refuses_what_the_role_may_not_see(
    tmp_path: Path,
) -> None:
    async for home in open_home(tmp_path, AgentSettings(guests=True)):
        home.model.add(
            calls(("state", {"entities": ["weather.home", "home.living", "nowhere.x"]})),
            say("It will rain at 15:00, about 2.5 mm."),
            calls(("state", {"entities": ["weather.home"]})),
            calls(("state", {"entities": ["weather.home", "home.living"]})),
            say("I can't see the forecast."),
        )

        run = await home.agent.run(ask("will it rain at 15:00?"), lambda _: None)

        assert "weather.home" in home.model.system(0)
        result = json.loads(tool_results(home.model.sent[1][0])[-1])
        assert result["states"][0]["id"] == "weather.home"
        assert result["states"][0]["status"] == "live"
        hours = result["states"][0]["value"]["hourly"]
        assert {"time": "2026-11-21T15:00", "precip_mm": 2.5} in hours
        assert len(hours) == 24
        assert result["states"][1] == {
            "id": "home.living",
            "status": "live",
            "value": {"on": True, "brightness": 100},
        }
        assert result["states"][2]["error"] == "not_found"
        assert run.reply == "It will rain at 15:00, about 2.5 mm."

        guest = await home.agent.run(ask("will it rain?", role="guest"), lambda _: None)

        assert "weather.home" not in home.model.system(2)
        assert [s.status for s in guest.steps] == ["failed", "ok"]
        refused, partial = tool_results(home.model.sent[4][0])[-2:]
        assert json.loads(refused) == {
            "error": "not_found",
            "message": "no entity weather.home",
        }
        assert [e.get("error") for e in json.loads(partial)["states"]] == ["not_found", None]


async def test_state_cuts_a_long_value_and_says_so(home: Rig) -> None:
    connection = home.hub.operations.running("weather").instance
    assert isinstance(connection, Sky)
    connection.entities["home"].set(forecast(200))
    home.model.add(calls(("state", {"entities": ["weather.home"]})), say("Wet."))

    await home.agent.run(ask("the whole forecast"), lambda _: None)

    (entry,) = json.loads(tool_results(home.model.sent[1][0])[-1])["states"]
    full = json.dumps(forecast(200).model_dump(mode="json"), separators=(",", ":"))
    assert entry["value"] == full[:4000]
    assert entry["note"] == f"value cut: the first 4000 of {len(full)} characters of its JSON"


async def test_the_snapshot_comes_last_and_the_prefix_before_it_stays(home: Rig) -> None:
    home.model.add(
        calls(("media_control", {"player": "cinema.tv", "command": "pause"})),
        say("Paused."),
        say("Still paused."),
    )

    run = await home.agent.run(ask("pause"), lambda _: None)
    await home.agent.run(ask("is it paused?"), lambda _: None)

    first, second, third = (sent for sent, _ in home.model.sent)
    assert isinstance(first[0], SystemMessage)
    assert 'cinema.tv "TV" [media_player]' in first[0].content
    assert [m.role for m in first] == ["system", "user", "user"]
    assert all(is_snapshot(m[-1]) for m in (first, second, third))
    assert sum(is_snapshot(m) for m in second) == 1
    assert second[: len(first) - 1] == first[:-1]
    assert [m.role for m in second[len(first) - 1 : -1]] == ["assistant", "tool"]
    assert not any(is_snapshot(m) for m in run.messages)
    # The next request: the system prompt, the first run as history, the new request.
    assert third[0] == first[0]
    assert third[1:-2] == run.messages
    assert third[-2] == UserMessage(content="is it paused?")
    # The cache points: the system prompt, and the conversation through the request.
    assert home.model.cache_points == [(0, 1), (0, 1), (0, len(third) - 2)]
