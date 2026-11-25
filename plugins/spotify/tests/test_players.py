"""Soloist players in a real hub: a double of Soloist's WebSocket API on loopback, a fake
user manager at the process command seam, a double of the Web API's player calls, and a
fake pw-record on the PATH."""

import asyncio
import json
import os
import sys
import time
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from fake_systemd import FakeSystemd
from pydantic import JsonValue
from shelter.auth import Client
from shelter.channels import SocketClient
from shelter.processes import SystemdRunner
from shelter.sessions import Outbox
from shelter.supervisor import Health
from shelter.wire import ChannelMessage
from shelter_core import Caller, ConnectionUnavailable, InvalidArguments, Role, ShelterError
from shelter_media import MediaItem, MediaPage, PlayerFeatures, PlayerState
from shelter_spotify import PLUGIN
from supervision import GUEST, OWNER, SupervisedHub, supervising, until
from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.exceptions import ConnectionClosed

WAIT = 5.0
CLIENT_ID = "c" * 32
KEY = "soloist-key"
LIB = "spotify.library"
PC = "spotify.pc"
UNIT = "shelter-spotify-pc.service"
COVER = "ab67616d0000b273" + "1" * 24
SMALL = "ab67616d00004851" + "2" * 24
SOLOIST = PlayerFeatures(seek=True, skip=True, spectrum=True)

type Json = dict[str, Any]


def uri(kind: str, n: int) -> str:
    return f"spotify:{kind}:{kind[:2]}{n:020d}"


TRACKS = [uri("track", n) for n in range(1, 4)]
PLAYLIST = uri("playlist", 1)
ARTIST = uri("artist", 1)


def soloist_item(track: str) -> Json:
    n = TRACKS.index(track) + 1
    return {
        "uri": track,
        "entity_type": "track",
        "decorations": {
            "identity": {"name": f"Track {n}"},
            "creators": [{"entity": {"decorations": {"identity": {"name": "Nina Simone"}}}}],
            "visual_identity": {
                "cover": [
                    {"url": f"https://i.scdn.co/image/{SMALL}", "size": "small"},
                    {"url": f"https://i.scdn.co/image/{COVER}", "size": "default"},
                ]
            },
            "playback": {"duration_ms": 200_000},
        },
    }


class FakeSoloist:
    """Soloist's WebSocket API: it listens on loopback and writes its port to its data
    dir. Commands change its state and it reports each change as an event."""

    def __init__(self, data: Path) -> None:
        self.data = data
        self.commands: list[Json] = []
        self.refuse: dict[str, str] = {}
        self.logged_in = True
        self.active = False
        self.status = "idle"
        self.track: str | None = None
        self.context: str | None = None
        self.position_ms = 0.0
        self.volume = 50
        self.options: Json = {"shuffle": False, "repeat": "off"}
        self.repeat_context = self.repeat_track = False
        self.upcoming: list[Json] = []
        self.queries: list[Json] = []
        self._outs: dict[ServerConnection, asyncio.Queue[Json]] = {}
        self._server: Server | None = None

    async def start(self) -> None:
        self.data.mkdir(parents=True, exist_ok=True)
        self._server = await serve(self._session, "127.0.0.1", 0)
        port = next(iter(self._server.sockets)).getsockname()[1]
        (self.data / "ws.port").write_text(f"{port}\n")

    async def stop(self) -> None:
        assert self._server is not None
        self._server.close()
        await self._server.wait_closed()

    def play(self, track: str, context: str | None = None) -> None:
        self.track, self.context = track, context
        self.status, self.active, self.position_ms = "playing", True, 0.0
        self._emit(self._playback())

    async def _session(self, ws: ServerConnection) -> None:
        out = self._outs[ws] = asyncio.Queue[Json]()
        try:
            async with asyncio.TaskGroup() as group:
                writer = group.create_task(self._write(ws, out))
                try:
                    async for text in ws:
                        self._command(json.loads(text), out)
                except ConnectionClosed:
                    pass
                writer.cancel()
        finally:
            del self._outs[ws]

    async def _write(self, ws: ServerConnection, out: asyncio.Queue[Json]) -> None:
        while True:
            await ws.send(json.dumps(await out.get()))

    def _emit(self, event: Json) -> None:
        for out in self._outs.values():
            out.put_nowait(event)

    def _playback(self) -> Json:
        return {
            "type": "playback_state",
            "status": self.status,
            "is_active": self.active,
            "item": soloist_item(self.track) if self.track else None,
            "context": {"uri": self.context} if self.context else None,
            "position": self._position(),
            "volume": self.volume,
            "options": self.options,
        }

    def _position(self) -> Json:
        speed = 1.0 if self.status == "playing" else 0.0
        return {"position_ms": self.position_ms, "timestamp_ms": time.time() * 1000, "speed": speed}

    def _command(self, message: Json, out: asyncio.Queue[Json]) -> None:
        name = message["command"]
        if name == "get_auth_state":
            out.put_nowait({"type": "auth_state", "logged_in": self.logged_in, "device_name": "PC"})
            if self.logged_in:
                out.put_nowait(self._playback())
            return
        if name == "get_queue":  # a query: answered by an event, not a command_result
            self.queries.append(message)
            out.put_nowait({"type": "queue_changed", "previous": [], "upcoming": self.upcoming})
            return
        self.commands.append(message)
        if name in self.refuse:
            out.put_nowait({"type": "error", "message": self.refuse[name]})
            return
        out.put_nowait({"type": "command_result", "command": name})
        self._apply(name, message)

    def _apply(self, name: str, message: Json) -> None:
        match name:
            case "play" if "uri" in message:
                played: str = message["uri"]
                if played.startswith("spotify:track:"):
                    self.play(played)
                else:
                    self.play(TRACKS[0], played)
            case "play" | "pause":
                self.status = "playing" if name == "play" else "paused"
                self._emit({"type": "playback_changed", "status": self.status})
            case "skip_next" | "skip_prev":
                at = TRACKS.index(self.track) if self.track else 0
                step = 1 if name == "skip_next" else -1
                self.track = TRACKS[max(0, min(len(TRACKS) - 1, at + step))]
                self.position_ms = 0.0
                self._emit({"type": "track_changed", "item": soloist_item(self.track)})
                self._emit({"type": "position_sync", "position": self._position()})
            case "seek":
                self.position_ms = float(message["position_ms"])
                self._emit({"type": "position_sync", "position": self._position()})
            case "set_volume":
                self.volume = message["volume"]
                self._emit({"type": "volume_changed", "volume": self.volume})
            case "set_shuffle":
                self.options = self.options | {"shuffle": message["enabled"]}
                self._emit({"type": "options_changed", "options": self.options})
            case "set_repeat_context" | "set_repeat_track":
                if name == "set_repeat_context":
                    self.repeat_context = message["enabled"]
                else:
                    self.repeat_track = message["enabled"]
                repeat = (
                    "track" if self.repeat_track else "context" if self.repeat_context else "off"
                )
                self.options = self.options | {"repeat": repeat}
                self._emit({"type": "options_changed", "options": self.options})
            case "activate":
                self.active = True
                self._emit({"type": "device_changed", "is_active": True, "device_name": "PC"})
            case _:
                pass


class FakeWebApi:
    """The accounts service and the Web API's player calls, for one account."""

    def __init__(self, soloist: FakeSoloist) -> None:
        self.soloist = soloist
        self.requests: list[httpx.Request] = []
        self.devices: list[Json] = [{"id": "dev-pc", "name": "PC"}, {"name": "No id"}]
        self.gone = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.host == "accounts.spotify.com":
            return httpx.Response(200, json={"access_token": "access", "expires_in": 3600})
        path = request.url.path.removeprefix("/v1")
        if path == "/me":
            return httpx.Response(200, json={"id": "giorgos", "display_name": "Giorgos"})
        if path == "/me/player/devices":
            return httpx.Response(200, json={"devices": self.devices})
        if path == "/me/player/play" and request.method == "PUT":
            listed = {d.get("id") for d in self.devices}
            if self.gone or request.url.params.get("device_id") not in listed:
                error = {"status": 404, "message": "Device not found"}
                return httpx.Response(404, json={"error": error})
            body = json.loads(request.content)
            offset = body.get("offset", {}).get("uri")
            self.soloist.play(offset or TRACKS[0], body["context_uri"])
            return httpx.Response(204)
        raise AssertionError(f"unexpected {request.method} {path}")

    def player_calls(self) -> list[tuple[str, str, JsonValue]]:
        return [
            (r.method, str(r.url).removeprefix("https://api.spotify.com/v1"), _body(r))
            for r in self.requests
            if r.url.path.startswith("/v1/me/player")
        ]


def _body(request: httpx.Request) -> JsonValue:
    return json.loads(request.content) if request.content else None


@pytest.fixture(autouse=True)
def xdg(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Never the real Soloist's data or cache."""
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "share"))
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path / "cache"))


@pytest.fixture
def binary(tmp_path: Path) -> Path:
    path = tmp_path / "bin" / "soloist"
    path.parent.mkdir()
    path.write_text("")
    path.chmod(0o755)
    return path


@pytest.fixture
async def soloist(tmp_path: Path) -> AsyncIterator[FakeSoloist]:
    fake = FakeSoloist(tmp_path / "soloist-data")
    await fake.start()
    yield fake
    await fake.stop()


@pytest.fixture
def web(soloist: FakeSoloist) -> FakeWebApi:
    return FakeWebApi(soloist)


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


@pytest.fixture
async def hub(
    tmp_path: Path, web: FakeWebApi, systemd: FakeSystemd
) -> AsyncIterator[SupervisedHub]:
    async with supervising(
        tmp_path,
        [PLUGIN],
        public_url="https://hub.example",
        transport=httpx.MockTransport(web),
        runner=SystemdRunner(systemd, hub="0123abcd"),
    ) as hub:
        yield hub


def pc_player(soloist: FakeSoloist) -> JsonValue:
    return {"id": "pc", "name": "PC", "data_dir": str(soloist.data)}


def settings(soloist: FakeSoloist, binary: Path, **more: JsonValue) -> dict[str, JsonValue]:
    values: dict[str, JsonValue] = {
        "client_id": CLIENT_ID,
        "refresh_token": "saved",
        "soloist_api_key": KEY,
        "soloist_binary": str(binary),
        "players": [pc_player(soloist)],
        "other_devices": False,  # polled; test_web_players.py covers them
    }
    return values | more


async def health(hub: SupervisedHub) -> Health:
    return await hub.supervisor.health("spotify")


async def add(hub: SupervisedHub, values: dict[str, JsonValue]) -> Health:
    await hub.supervisor.add("spotify", values)
    await hub.until_status("spotify", "running")
    return await health(hub)


async def eventually(check: Callable[[], bool]) -> None:
    async def checked() -> bool:
        return check()

    await until(checked)


def idle(volume: int) -> PlayerState:
    return PlayerState(state="idle", volume=volume, features=SOLOIST)


def player(hub: SupervisedHub) -> PlayerState | None:
    """The player's value while it is live."""
    state = hub.registry.state(PC)
    if state is None or state.status != "live":
        return None
    assert isinstance(state.value, PlayerState)
    return state.value


def status(hub: SupervisedHub) -> str | None:
    state = hub.registry.state(PC)
    return state.status if state else None


async def run(hub: SupervisedHub, op: str, caller: Caller = OWNER, **args: JsonValue) -> object:
    return await hub.call(PC, op, args, caller)


@pytest.fixture
async def running(hub: SupervisedHub, soloist: FakeSoloist, binary: Path) -> SupervisedHub:
    """A logged-in account with one Soloist player, idle."""
    await add(hub, settings(soloist, binary))
    await eventually(lambda: player(hub) == idle(50))
    return hub


class TestProcesses:
    async def test_each_player_runs_as_a_unit_with_the_key_only_in_its_environment(
        self,
        hub: SupervisedHub,
        soloist: FakeSoloist,
        binary: Path,
        systemd: FakeSystemd,
        tmp_path: Path,
    ) -> None:
        den: JsonValue = {"id": "den", "name": "Den", "pipewire_device": "alsa_output.usb"}
        found = await add(hub, settings(soloist, binary, players=[pc_player(soloist), den]))

        pc, second = systemd.units[UNIT], systemd.units["shelter-spotify-den.service"]
        launch = 'exec "$0" "$@" --api-key "$SOLOIST_API_KEY"'
        assert pc.argv[:4] == ["/bin/sh", "-c", launch, str(binary)]
        assert pc.argv[4:] == [
            "--device-name", "PC", "--data-dir", str(soloist.data), "--ws", "127.0.0.1:0"
        ]  # fmt: skip
        assert second.argv[4:] == [
            "--device-name", "Den",
            "--data-dir", str(tmp_path / "share" / "soloist-den"),
            "--ws", "127.0.0.1:0",
            "--cache-dir", str(tmp_path / "cache" / "soloist-den"),
            "--pipewire-device", "alsa_output.usb",
        ]  # fmt: skip
        assert pc.env == second.env == {"SOLOIST_API_KEY": KEY}
        assert pc.prevent == {10}
        assert not any(KEY in arg for command in systemd.commands for arg in command)
        assert found == Health(level="ok")

    async def test_the_first_player_uses_soloists_own_data_dir(
        self,
        hub: SupervisedHub,
        soloist: FakeSoloist,
        binary: Path,
        systemd: FakeSystemd,
        tmp_path: Path,
    ) -> None:
        await add(hub, settings(soloist, binary, players=[{"id": "pc", "name": "PC"}]))

        argv = systemd.units[UNIT].argv
        assert argv[argv.index("--data-dir") + 1] == str(tmp_path / "share" / "soloist")
        assert "--cache-dir" not in argv

    async def test_without_the_key_or_the_program_no_player_runs_and_health_says_why(
        self, hub: SupervisedHub, soloist: FakeSoloist, binary: Path, systemd: FakeSystemd
    ) -> None:
        found = await add(hub, settings(soloist, binary, soloist_api_key=None))

        assert systemd.units == {}
        assert found == Health(
            level="degraded", problem="add the Soloist API key (soloist_api_key)"
        )
        assert status(hub) == "offline"

        missing = binary.with_name("missing")
        await hub.supervisor.change("spotify", settings(soloist, missing))
        await hub.until_status("spotify", "running")
        assert await health(hub) == Health(
            level="degraded", problem=f"no Soloist program at {missing}"
        )
        assert systemd.units == {}

    async def test_an_expired_build_shows_in_health(
        self, running: SupervisedHub, systemd: FakeSystemd
    ) -> None:
        systemd.exit(UNIT, 10)

        assert await health(running) == Health(
            level="error", problem="pc: Soloist's build expired: install a new one"
        )

    async def test_players_need_distinct_ids_and_names(
        self, hub: SupervisedHub, soloist: FakeSoloist, binary: Path
    ) -> None:
        refused: list[list[JsonValue]] = [
            [{"id": "pc", "name": "PC"}, {"id": "pc", "name": "Den"}],
            [{"id": "pc", "name": "PC"}, {"id": "den", "name": "pc"}],
            [{"id": "library", "name": "PC"}],
            [{"id": "PC", "name": "PC"}],
        ]
        for players in refused:
            with pytest.raises(ShelterError):
                await hub.supervisor.add("spotify", settings(soloist, binary, players=players))


class TestState:
    async def test_what_plays_comes_from_soloists_events(
        self, running: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        soloist.play(TRACKS[1], PLAYLIST)

        await eventually(lambda: (p := player(running)) is not None and p.state == "playing")
        value = player(running)
        assert value is not None
        assert value.item == MediaItem(
            id=f"{LIB}:{PLAYLIST}|{TRACKS[1]}",
            source=LIB,
            kind="track",
            title="Track 2",
            subtitle="Nina Simone",
            image=COVER,
            duration=200.0,
        )
        assert (value.position, value.duration, value.volume) == (0.0, 200.0, 50)
        assert value.position_at == pytest.approx(time.time(), abs=5)

    async def test_an_unpaired_player_is_offline_and_health_says_how_to_pair_it(
        self, hub: SupervisedHub, soloist: FakeSoloist, binary: Path
    ) -> None:
        soloist.logged_in = False
        await add(hub, settings(soloist, binary))

        found = await hub.until_health("spotify", lambda h: h.level != "ok")
        assert found == Health(
            level="degraded", problem="pair it once: pick 'PC' in the Spotify app on your phone"
        )
        assert status(hub) == "offline"
        with pytest.raises(ConnectionUnavailable, match="pair it once"):
            await run(hub, "media.player.control", command="play")

    async def test_a_player_whose_socket_closes_is_offline_until_it_is_back(
        self, running: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await soloist.stop()

        await eventually(lambda: status(running) == "offline")
        with pytest.raises(ConnectionUnavailable, match="PC isn't running"):
            await run(running, "media.player.control", command="pause")

        await soloist.start()
        await eventually(lambda: player(running) is not None)


class TestPlay:
    async def test_a_track_plays_over_the_socket(
        self, running: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await run(running, "media.player.play", GUEST, item=f"{LIB}:{TRACKS[2]}")

        assert soloist.commands == [{"type": "command", "command": "play", "uri": TRACKS[2]}]
        value = player(running)
        assert value is not None and value.state == "playing"
        assert value.item is not None and value.item.id == f"{LIB}:{TRACKS[2]}"

    async def test_an_album_or_playlist_plays_from_its_start_over_the_socket(
        self, running: SupervisedHub, soloist: FakeSoloist, web: FakeWebApi
    ) -> None:
        await run(running, "media.player.play", item=f"{LIB}:{PLAYLIST}")

        assert soloist.commands == [{"type": "command", "command": "play", "uri": PLAYLIST}]
        assert web.player_calls() == []
        value = player(running)
        assert value is not None and value.item is not None
        assert value.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[0]}"

    async def test_a_track_inside_a_playlist_plays_the_playlist_from_it_through_the_web_api(
        self, running: SupervisedHub, soloist: FakeSoloist, web: FakeWebApi
    ) -> None:
        await run(running, "media.player.play", item=f"{LIB}:{PLAYLIST}|{TRACKS[1]}")

        assert web.player_calls() == [
            ("GET", "/me/player/devices", None),
            (
                "PUT",
                "/me/player/play?device_id=dev-pc",
                {"context_uri": PLAYLIST, "offset": {"uri": TRACKS[1]}},
            ),
        ]
        assert soloist.commands == []
        value = player(running)
        assert value is not None and value.item is not None
        assert value.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[1]}"

    async def test_an_artist_plays_through_the_web_api(
        self, running: SupervisedHub, web: FakeWebApi
    ) -> None:
        await run(running, "media.player.play", item=f"{LIB}:{ARTIST}")

        assert web.player_calls()[-1] == (
            "PUT",
            "/me/player/play?device_id=dev-pc",
            {"context_uri": ARTIST},
        )

    async def test_a_player_spotify_does_not_list_is_woken_then_plays_what_it_can(
        self, running: SupervisedHub, soloist: FakeSoloist, web: FakeWebApi
    ) -> None:
        web.devices = []

        await run(running, "media.player.play", item=f"{LIB}:{PLAYLIST}|{TRACKS[1]}")
        assert [c["command"] for c in soloist.commands] == ["activate", "play"]
        assert soloist.commands[-1]["uri"] == TRACKS[1]

        with pytest.raises(ConnectionUnavailable, match="Spotify doesn't list PC"):
            await run(running, "media.player.play", item=f"{LIB}:{ARTIST}")

    async def test_a_device_spotify_no_longer_sees_is_unavailable(
        self, running: SupervisedHub, web: FakeWebApi
    ) -> None:
        web.gone = True

        with pytest.raises(ConnectionUnavailable, match="Device not found"):
            await run(running, "media.player.play", item=f"{LIB}:{ARTIST}")

    async def test_only_this_librarys_items_play(self, running: SupervisedHub) -> None:
        for item in ("jellyfin.library:abc", f"{LIB}:folder:liked", f"{LIB}:spotify:show:1"):
            with pytest.raises(InvalidArguments):
                await run(running, "media.player.play", item=item)

    async def test_soloists_refusal_is_the_error(
        self, running: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        soloist.refuse["play"] = "not allowed"

        with pytest.raises(InvalidArguments, match="Soloist: not allowed"):
            await run(running, "media.player.play", item=f"{LIB}:{TRACKS[0]}")


class TestControls:
    @pytest.fixture
    async def playing(self, running: SupervisedHub, soloist: FakeSoloist) -> SupervisedHub:
        soloist.play(TRACKS[1], PLAYLIST)
        await eventually(lambda: (p := player(running)) is not None and p.state == "playing")
        soloist.commands.clear()
        return running

    async def test_toggle_pauses_and_resumes(
        self, playing: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await run(playing, "media.player.control", GUEST, command="toggle")
        assert (value := player(playing)) is not None and value.state == "paused"

        await run(playing, "media.player.control", command="toggle")
        assert (value := player(playing)) is not None and value.state == "playing"
        assert [c["command"] for c in soloist.commands] == ["pause", "play"]

    async def test_next_and_previous_skip(
        self, playing: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await run(playing, "media.player.control", command="next")
        value = player(playing)
        assert value is not None and value.item is not None
        assert value.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[2]}"

        await run(playing, "media.player.control", command="previous")
        value = player(playing)
        assert value is not None and value.item is not None
        assert value.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[1]}"
        assert [c["command"] for c in soloist.commands] == ["skip_next", "skip_prev"]

    async def test_previous_well_into_a_track_restarts_it(
        self, playing: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await run(playing, "media.player.seek", position=60)
        await run(playing, "media.player.control", command="previous")

        assert soloist.commands == [
            {"type": "command", "command": "seek", "position_ms": 60_000},
            {"type": "command", "command": "seek", "position_ms": 0},
        ]
        assert (value := player(playing)) is not None and value.position == 0.0

    async def test_volume_and_mute(self, playing: SupervisedHub, soloist: FakeSoloist) -> None:
        await run(playing, "media.player.volume", level=30)
        assert (value := player(playing)) is not None and value.volume == 30

        await run(playing, "media.player.volume", muted=True)
        await run(playing, "media.player.volume", muted=False)
        assert [c.get("volume") for c in soloist.commands] == [30, 0, 30]
        assert (value := player(playing)) is not None and value.volume == 30

    async def test_shuffle_repeat_queue_and_activate(
        self, playing: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        await run(playing, "media.player.shuffle", GUEST, on=True)
        await run(playing, "media.player.repeat", mode="track")
        await run(playing, "media.player.repeat", mode="context")
        await run(playing, "spotify.player.add_to_queue", item=f"{LIB}:{PLAYLIST}|{TRACKS[0]}")
        await run(playing, "spotify.player.activate")

        assert [(c["command"], c.get("enabled", c.get("uri"))) for c in soloist.commands] == [
            ("set_shuffle", True),
            ("set_repeat_context", False),
            ("set_repeat_track", True),
            ("set_repeat_track", False),
            ("set_repeat_context", True),
            ("add_to_queue", TRACKS[0]),
            ("activate", None),
        ]
        assert soloist.options == {"shuffle": True, "repeat": "context"}

    async def test_shuffle_and_repeat_show_in_the_state_after_a_change(
        self, playing: SupervisedHub
    ) -> None:
        assert (v := player(playing)) is not None and (v.shuffle, v.repeat) == (False, "off")

        await run(playing, "media.player.shuffle", on=True)
        assert (v := player(playing)) is not None and v.shuffle is True
        await run(playing, "media.player.repeat", mode="track")
        assert (v := player(playing)) is not None and v.repeat == "track"

    async def test_the_queue_lists_what_plays_next(
        self, playing: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        soloist.upcoming = [
            {"uid": "q1", "source": "queue", "item": soloist_item(TRACKS[2])},
            {"uid": "c1", "source": "context", "item": soloist_item(TRACKS[0])},
            {"uid": "x", "source": "autoplay", "item": None},
        ]

        page = await run(playing, "spotify.player.queue", GUEST)

        assert isinstance(page, MediaPage)
        assert (page.source, page.title) == (LIB, "Queue")
        assert [i.id for i in page.items] == [f"{LIB}:{TRACKS[2]}", f"{LIB}:{PLAYLIST}|{TRACKS[0]}"]
        assert page.items[0].title == "Track 3"
        assert soloist.queries == [{"type": "command", "command": "get_queue", "limit": 50}]

    async def test_an_idle_player_has_no_queue(
        self, running: SupervisedHub, soloist: FakeSoloist
    ) -> None:
        page = await run(running, "spotify.player.queue")

        assert isinstance(page, MediaPage) and page.items == ()
        assert soloist.queries == []

    async def test_only_tracks_can_be_queued(self, playing: SupervisedHub) -> None:
        with pytest.raises(InvalidArguments, match="only Spotify tracks"):
            await run(playing, "spotify.player.add_to_queue", item=f"{LIB}:{PLAYLIST}")

    async def test_there_are_no_tracks_to_choose(self, playing: SupervisedHub) -> None:
        with pytest.raises(InvalidArguments, match="no audio or subtitle tracks"):
            await run(playing, "media.player.select_track", kind="audio", track="1")


PW_RECORD = """#!{python}
import json, math, struct, sys, time
with open({args!r}, "w") as f:
    json.dump(sys.argv[1:], f)
n = 0
while True:
    sys.stdout.buffer.write(b"".join(
        struct.pack("<ff", v, v)
        for v in (0.5 * math.sin(2 * math.pi * 1000 * (n + i) / 48000) for i in range(1600))
    ))
    sys.stdout.buffer.flush()
    n += 1600
    time.sleep(1 / 30)
"""


@pytest.fixture
def pw_record(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """pw-record: keeps its arguments in the returned file, then plays a 1 kHz tone."""
    folder = tmp_path / "pw-bin"
    folder.mkdir()
    args = tmp_path / "pw-record.json"
    program = folder / "pw-record"
    program.write_text(PW_RECORD.format(python=sys.executable, args=str(args)))
    program.chmod(0o755)
    monkeypatch.setenv("PATH", f"{folder}{os.pathsep}{os.environ['PATH']}")
    return args


def watcher(hub: SupervisedHub, topic: str, role: Role = "guest") -> tuple[SocketClient, Outbox]:
    outbox = Outbox(limit=100, full=lambda: None)
    client = SocketClient(Client("c9", f"{role} phone", role, 0.0, None), outbox, None)
    msg = ChannelMessage.model_validate(
        {"channel": "spotify.spectrum", "do": "watch", "topic": topic}
    )
    hub.supervisor.channels.receive(client, msg)
    return client, outbox


async def frame(outbox: Outbox) -> dict[str, Any]:
    async with asyncio.timeout(WAIT):
        sent: dict[str, Any] = json.loads((await outbox.take())[-1])
    return sent


class TestSpectrum:
    async def test_a_soloist_player_can_show_its_sound(self, running: SupervisedHub) -> None:
        value = player(running)
        assert value is not None and value.features.spectrum

    async def test_a_watcher_gets_frames_of_the_sink_the_player_plays_to(
        self, hub: SupervisedHub, soloist: FakeSoloist, binary: Path, pw_record: Path
    ) -> None:
        pc: JsonValue = {
            "id": "pc",
            "name": "PC",
            "data_dir": str(soloist.data),
            "pipewire_device": "dac",
        }
        await add(hub, settings(soloist, binary, players=[pc]))

        client, outbox = watcher(hub, PC)
        sent = await frame(outbox)
        hub.supervisor.channels.closed(client)

        assert (sent["channel"], sent["topic"]) == ("spotify.spectrum", PC)
        assert len(sent["bands"]) == 64
        assert max(sent["bands"]) > 200
        args = json.loads(await asyncio.to_thread(pw_record.read_text))
        assert args[:2] == ["--raw", "--rate"]
        assert args[-3:] == ["--target", "dac", "-"]

    async def test_a_guest_does_not_watch_a_player_the_owner_hid(
        self, running: SupervisedHub, pw_record: Path
    ) -> None:
        await running.supervisor.set_guests(PC, False)

        guest, nothing = watcher(running, PC)
        await asyncio.sleep(0.2)
        running.supervisor.channels.closed(guest)
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.05):
                await nothing.take()

        owner, outbox = watcher(running, PC, "owner")
        sent = await frame(outbox)
        running.supervisor.channels.closed(owner)
        assert sent["topic"] == PC

    async def test_a_topic_that_is_not_a_soloist_player_gets_nothing(
        self, running: SupervisedHub, pw_record: Path
    ) -> None:
        client, outbox = watcher(running, "spotify.phone")
        await asyncio.sleep(0.2)
        running.supervisor.channels.closed(client)

        assert not await asyncio.to_thread(pw_record.exists)
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.05):
                await outbox.take()
