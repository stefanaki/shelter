"""An output on a screen: the machine's sound goes to a null sink, and a screen (a TV's, of
the media plugin) plays the sink's monitor as a stream source. The screen here is a fake
player of a plugin of its own; the pipewire plugin runs on the sound double of
sound_home.py."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from assembled import hub_paths, make_hub
from pydantic import JsonValue
from shelter.hub import Hub
from shelter_core import Caller, Connection, OperationFailed, Percent, Plugin, Settings
from shelter_media import Feed, PlayerProfile, StreamRequest
from shelter_media.player import Command, Player, PlayerState, Position, Track, TrackKind
from shelter_pipewire.entities import ScreenOutput
from sound_home import (
    SET_OUTPUT,
    SET_VOLUME,
    WIRED_SPEAKERS,
    Machine,
    call,
    on_machine,
    restarted,
    started,
    until,
    value,
)

TV, SPEAKERS, SCREEN = "pipewire.tv", "pipewire.speakers", "screens.tv"
NULL_SINK = "shelter_tv"
SETTINGS: dict[str, JsonValue] = {
    "outputs": [
        {"id": "speakers", "name": "Speakers", "sink": WIRED_SPEAKERS},
        {"id": "tv", "name": "TV", "screen": SCREEN},
    ],
    "players": ["spotify.pc"],
    "poll_seconds": 300,
}


class FakeScreen(Player[PlayerState], package="screens", type_name="screen"):
    """A TV's screen as the media plugin gives it: it plays a stream source by its id."""

    def __init__(self) -> None:
        super().__init__("tv", name="TV")
        self.played: list[str] = []
        self.commands: list[Command] = []
        self.refusal: str | None = None
        # Set: play waits on it, as while the TV turns on and the app opens.
        self.starting: asyncio.Event | None = None

    async def play(self, item: str, caller: Caller, resume: bool = True) -> None:
        if self.refusal is not None:
            raise OperationFailed(self.refusal)
        self.played.append(item)
        if self.starting is not None:
            await self.starting.wait()
        self.update(state="playing", stream_source=item, title="TV")

    async def control(self, command: Command) -> None:
        self.commands.append(command)
        if command == "stop":
            self.update(state="idle", stream_source=None, title=None)

    async def seek(self, position: Position) -> None:
        raise AssertionError("not used")

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None:
        self.update(
            volume=self.now.volume if level is None else level,
            muted=self.now.muted if muted is None else muted,
        )

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None:
        raise AssertionError("not used")

    @property
    def now(self) -> PlayerState:
        found = self.state
        assert found is not None
        return found


class Screens(Connection[Settings]):
    async def start(self) -> None:
        self.add(FakeScreen()).state = PlayerState(state="idle", volume=30, muted=False)


SCREENS = Plugin("screens", "Screens", Screens, types=[FakeScreen])


@pytest.fixture
def machine() -> Machine:
    return Machine()


@pytest.fixture
async def hub(tmp_path: Path, machine: Machine) -> AsyncIterator[Hub]:
    hub = make_hub(hub_paths(tmp_path), [on_machine(machine), SCREENS])
    async with hub.running():
        await hub.supervisor.add("screens", {})
        yield hub


def screen(hub: Hub) -> FakeScreen:
    connection = hub.supervisor.running("screens")
    assert connection is not None
    found = connection.entities["tv"]
    assert isinstance(found, FakeScreen)
    return found


def output(hub: Hub) -> ScreenOutput:
    connection = hub.supervisor.running("pipewire")
    assert connection is not None
    found = connection.entities["tv"]
    assert isinstance(found, ScreenOutput)
    return found


async def test_a_screen_output_has_a_null_sink_and_is_a_stream_source(
    hub: Hub, machine: Machine
) -> None:
    await started(hub, SETTINGS)

    assert machine.null_sinks[NULL_SINK][1] == "TV"
    info = hub.registry.info(TV)
    assert info is not None
    assert info.types == (
        "pipewire.screen_output",
        "pipewire.output",
        "media.audio_output",
        "media.stream_source",
    )
    request = StreamRequest(
        profile=PlayerProfile(name="t", containers=(), video_codecs=(), audio_codecs=())
    )
    assert await output(hub).stream(request) == Feed.sound(f"{NULL_SINK}.monitor")
    tv = value(hub, TV)
    assert (tv.active, tv.connected, tv.connection, tv.connections) == (
        False,
        True,
        "screen",
        ("screen",),
    )
    assert (tv.volume, tv.muted) == (30, False)


async def test_switching_to_the_screen_moves_the_sound_and_plays_it_there(
    hub: Hub, machine: Machine
) -> None:
    await started(hub, SETTINGS)

    await call(hub, TV, SET_OUTPUT)

    assert machine.default == NULL_SINK
    assert machine.streams == {7: NULL_SINK}
    assert screen(hub).played == [TV]
    assert value(hub, TV).active
    assert not value(hub, SPEAKERS).active


async def test_switching_away_stops_the_screen(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    await call(hub, TV, SET_OUTPUT)

    await call(hub, SPEAKERS, SET_OUTPUT)

    assert machine.default == WIRED_SPEAKERS
    assert machine.streams == {7: WIRED_SPEAKERS}
    assert screen(hub).commands == ["stop"]
    assert not value(hub, TV).active


async def test_a_screen_that_shows_something_else_is_left_alone(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    await call(hub, TV, SET_OUTPUT)
    screen(hub).update(stream_source="webcam.desk")

    await call(hub, SPEAKERS, SET_OUTPUT)

    assert screen(hub).commands == []


async def test_a_screen_that_cannot_play_fails_the_switch_and_the_sound_stays(
    hub: Hub, machine: Machine
) -> None:
    await started(hub, SETTINGS)
    screen(hub).refusal = "the TV did not answer"

    with pytest.raises(OperationFailed, match="could not switch to TV: the TV did not answer"):
        await call(hub, TV, SET_OUTPUT)

    assert machine.default == WIRED_SPEAKERS
    assert machine.streams == {7: WIRED_SPEAKERS}


async def test_a_switch_while_the_screen_starts_wins(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    starting = screen(hub).starting = asyncio.Event()
    to_tv = asyncio.create_task(call(hub, TV, SET_OUTPUT))
    await until(lambda: screen(hub).played == [TV])

    await call(hub, SPEAKERS, SET_OUTPUT)
    starting.set()

    with pytest.raises(OperationFailed, match="a later switch took its place"):
        await to_tv
    assert machine.default == WIRED_SPEAKERS
    assert machine.streams == {7: WIRED_SPEAKERS}
    assert screen(hub).commands == ["stop"]


async def test_two_switches_to_the_screen_leave_it_playing(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    starting = screen(hub).starting = asyncio.Event()
    first = asyncio.create_task(call(hub, TV, SET_OUTPUT))
    second = asyncio.create_task(call(hub, TV, SET_OUTPUT))
    await until(lambda: screen(hub).played == [TV, TV])

    starting.set()

    with pytest.raises(OperationFailed, match="a later switch took its place"):
        await first
    await second
    assert screen(hub).commands == []
    assert machine.default == NULL_SINK


async def test_a_screen_whose_second_play_fails_is_stopped(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    starting = screen(hub).starting = asyncio.Event()
    first = asyncio.create_task(call(hub, TV, SET_OUTPUT))
    await until(lambda: screen(hub).played == [TV])
    screen(hub).refusal = "the TV did not answer"

    with pytest.raises(OperationFailed, match="the TV did not answer"):
        await call(hub, TV, SET_OUTPUT)
    starting.set()

    with pytest.raises(OperationFailed, match="a later switch took its place"):
        await first
    assert screen(hub).commands == ["stop"]
    assert machine.default == WIRED_SPEAKERS


async def test_a_switch_loads_a_null_sink_that_went_unnoticed(hub: Hub, machine: Machine) -> None:
    await started(hub, SETTINGS)
    del machine.null_sinks[NULL_SINK]  # no event: no refresh comes

    await call(hub, TV, SET_OUTPUT)

    assert NULL_SINK in machine.null_sinks
    assert machine.default == NULL_SINK


async def test_the_volume_is_the_screens(hub: Hub) -> None:
    await started(hub, SETTINGS)

    await call(hub, TV, SET_VOLUME, level=55, muted=True)

    assert (screen(hub).now.volume, screen(hub).now.muted) == (55, True)
    await until(lambda: value(hub, TV).volume == 55)
    assert value(hub, TV).muted


async def test_the_output_follows_the_screens_volume_and_whether_it_runs(hub: Hub) -> None:
    await started(hub, SETTINGS)

    screen(hub).update(volume=12)
    await until(lambda: value(hub, TV).volume == 12)

    await hub.supervisor.set_enabled("screens", False)
    await until(lambda: not value(hub, TV).connected)
    assert value(hub, TV).volume is None


async def test_a_null_sink_that_went_is_loaded_again(hub: Hub, machine: Machine) -> None:
    connection = await started(hub, SETTINGS)
    del machine.null_sinks[NULL_SINK]  # PipeWire restarted
    machine.changed()

    await until(lambda: NULL_SINK in machine.null_sinks)
    loaded = machine.null_sinks[NULL_SINK]

    await restarted(hub, connection)
    # Kept through the restart: the sound stays where it is.
    assert machine.null_sinks == {NULL_SINK: loaded}
    assert not [c for c in machine.commands if "unload-module" in c]


async def test_a_name_of_several_words_describes_the_null_sink_whole(
    hub: Hub, machine: Machine
) -> None:
    outputs: list[JsonValue] = [{"id": "tv", "name": "Living room TV", "screen": SCREEN}]
    await started(hub, {**SETTINGS, "outputs": outputs})

    assert machine.null_sinks[NULL_SINK][1] == "Living room TV"


async def test_a_null_sink_no_output_names_is_unloaded_at_start(hub: Hub, machine: Machine) -> None:
    machine.null_sinks["shelter_den"] = (7, "Den")
    machine.null_sinks["other_app"] = (8, "Other")

    await started(hub, SETTINGS)

    assert set(machine.null_sinks) == {NULL_SINK, "other_app"}
