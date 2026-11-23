"""Other Spotify Connect devices as players, in a real hub, against a double of the Web
API's device list and player calls."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
import pytest
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.config import Config, HubSettings, Paths
from shelter.hub import Hub
from shelter_core import ConnectionUnavailable, ShelterError
from shelter_core.media import MediaItem, MediaPage, MediaPlayer
from shelter_spotify import PLUGIN, web_driver, web_players

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
CLIENT_ID = "c" * 32
LIB = "spotify.library"
PHONE = "spotify.pixel_8"
PHONE_ID = "dev-phone"
COVER = "ab67616d0000b273" + "1" * 24

type Json = dict[str, Any]


def uri(kind: str, n: int) -> str:
    return f"spotify:{kind}:{kind[:2]}{n:020d}"


TRACKS = [uri("track", n) for n in range(1, 4)]
PLAYLIST = uri("playlist", 1)


def track(uri: str) -> Json:
    n = TRACKS.index(uri) + 1
    return {
        "uri": uri,
        "name": f"Track {n}",
        "duration_ms": 200_000,
        "artists": [{"name": "Nina Simone"}],
        "album": {"uri": uri.replace("track", "album"), "images": [{"url": COVER_URL}]},
    }


COVER_URL = f"https://i.scdn.co/image/{COVER}"


class FakeConnect:
    """The account's Connect devices and its playback, as the Web API shows them. Player
    commands change the playback at once."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.devices: list[Json] = [
            {"id": PHONE_ID, "name": "Pixel 8", "volume_percent": 70},
            {"id": "dev-pc", "name": "PC", "volume_percent": 50},
            {"id": "dev-tv", "name": "Living room TV", "volume_percent": 20},
            {"name": "Restricted"},
        ]
        self.device: str | None = None
        self.playing = False
        self.track: str | None = None
        self.context: str | None = None
        self.progress_ms = 0
        self.shuffle = False
        self.repeat = "off"
        self.queue = [TRACKS[2], "spotify:episode:ep00000000000001", TRACKS[0]]

    def play(self, track: str, context: str | None = None, device: str = PHONE_ID) -> None:
        self.device, self.track, self.context = device, track, context
        self.playing, self.progress_ms = True, 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.host == "accounts.spotify.com":
            return httpx.Response(200, json={"access_token": "access", "expires_in": 3600})
        path = request.url.path.removeprefix("/v1")
        q = request.url.params
        match request.method, path:
            case "GET", "/me":
                return httpx.Response(200, json={"id": "giorgos", "display_name": "Giorgos"})
            case "GET", "/me/player/devices":
                return httpx.Response(200, json={"devices": self.devices})
            case "GET", "/me/player":
                return self._playback()
            case "GET", "/me/player/queue":
                queue = [
                    track(u) if u in TRACKS else {"uri": u, "name": "An episode"}
                    for u in self.queue
                ]
                current = track(self.track) if self.track else None
                return httpx.Response(200, json={"currently_playing": current, "queue": queue})
            case _:
                return self._command(request.method, path, q, request.content)

    def _playback(self) -> httpx.Response:
        if self.device is None:
            return httpx.Response(204)
        device = next(d for d in self.devices if d.get("id") == self.device)
        body: Json = {
            "device": device,
            "is_playing": self.playing,
            "progress_ms": self.progress_ms,
            "item": track(self.track) if self.track else None,
            "context": {"uri": self.context} if self.context else None,
            "shuffle_state": self.shuffle,
            "repeat_state": self.repeat,
        }
        return httpx.Response(200, json=body)

    def _command(
        self, method: str, path: str, q: httpx.QueryParams, content: bytes
    ) -> httpx.Response:
        body: Json = json.loads(content) if content else {}
        device = q.get("device_id")
        if device is not None and device not in {d.get("id") for d in self.devices}:
            return httpx.Response(
                404, json={"error": {"status": 404, "message": "Device not found"}}
            )
        match method, path:
            case "PUT", "/me/player/play" if body:
                if "uris" in body:
                    self.play(body["uris"][0], None, device or PHONE_ID)
                else:
                    first = body.get("offset", {}).get("uri", TRACKS[0])
                    self.play(first, body["context_uri"], device or PHONE_ID)
            case "PUT", "/me/player/play":
                self.playing = True
            case "PUT", "/me/player/pause":
                self.playing = False
            case "POST", "/me/player/next" | "/me/player/previous":
                at = TRACKS.index(self.track) if self.track else 0
                step = 1 if path.endswith("next") else -1
                if at + step < 0:
                    error = {"status": 403, "message": "Restriction violated"}
                    return httpx.Response(403, json={"error": error})
                self.track, self.progress_ms = TRACKS[min(len(TRACKS) - 1, at + step)], 0
            case "PUT", "/me/player/seek":
                self.progress_ms = int(q["position_ms"])
            case "PUT", "/me/player/volume":
                for d in self.devices:
                    if d.get("id") == device:
                        d["volume_percent"] = int(q["volume_percent"])
            case "PUT", "/me/player":
                self.device = body["device_ids"][0]
            case "PUT", "/me/player/shuffle":
                self.shuffle = q["state"] == "true"
            case "PUT", "/me/player/repeat":
                self.repeat = q["state"]
            case "POST", "/me/player/queue":
                pass
            case _:
                raise AssertionError(f"unexpected {method} {path}")
        return httpx.Response(204)

    def commands(self) -> list[tuple[str, str, JsonValue]]:
        """The player commands sent, without the reads."""
        return [
            (r.method, str(r.url).removeprefix("https://api.spotify.com/v1"), _body(r))
            for r in self.requests
            if r.url.path.startswith("/v1/me/player") and r.method != "GET"
        ]


def _body(request: httpx.Request) -> JsonValue:
    return json.loads(request.content) if request.content else None


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """The double shows a change at once. Never the real Soloist's data."""
    monkeypatch.setattr(web_driver, "SETTLE", 0.0)
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "share"))
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path / "cache"))


@pytest.fixture
def connect() -> FakeConnect:
    return FakeConnect()


@pytest.fixture
async def hub(tmp_path: Path, connect: FakeConnect) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    config = Config(hub=HubSettings(public_url="https://hub.example"))
    hub = Hub(config=config, paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(connect))
    async with hub.running():
        yield hub


async def eventually(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


async def add(hub: Hub, **more: JsonValue) -> None:
    values: dict[str, JsonValue] = {"client_id": CLIENT_ID, "refresh_token": "saved"}
    await hub.connections.add("spotify", values | more)
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get("spotify")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    assert info.status == "running", info.problem


async def restart(hub: Hub) -> None:
    await hub.connections.set_enabled("spotify", False)
    await hub.connections.set_enabled("spotify", True)
    async with asyncio.timeout(WAIT):
        while (await hub.connections.get("spotify")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def name(hub: Hub, entity_id: str) -> str | None:
    """The entity's name, or None while the running connection has no such entity."""
    try:
        entity, _ = hub.operations.target(entity_id)
    except ShelterError:
        return None
    return entity.name


def value(hub: Hub, entity: str = PHONE) -> MediaPlayer | None:
    """The player's value while it is live."""
    state = hub.state.get(entity)
    if state is None or state.status != "live":
        return None
    assert isinstance(state.value, MediaPlayer)
    return state.value


def status(hub: Hub, entity: str = PHONE) -> str | None:
    state = hub.state.get(entity)
    return state.status if state else None


async def run(hub: Hub, op: str, caller: Caller = OWNER, **args: JsonValue) -> None:
    await hub.operations.run(op, {"player": PHONE, **args}, caller)


@pytest.fixture
async def running(hub: Hub) -> Hub:
    """A logged-in account; Spotify lists the phone, which plays nothing."""
    await add(hub)
    await eventually(lambda: value(hub) == MediaPlayer(state="idle", volume=70))
    return hub


class TestDiscovery:
    async def test_a_phone_running_spotify_shows_as_a_player(
        self, hub: Hub, connect: FakeConnect, tmp_path: Path
    ) -> None:
        await add(hub, ignore=["living room tv"])
        await eventually(lambda: value(hub) is not None)

        assert (name(hub, PHONE), name(hub, "spotify.pc")) == ("Pixel 8", "PC")
        assert name(hub, "spotify.living_room_tv") is None  # ignored
        assert name(hub, "spotify.restricted") is None  # no id: it cannot be driven
        entity, _ = hub.operations.target(PHONE)
        assert entity.guests
        assert {"play", "pause", "seek", "volume", "next_previous"} <= entity.capabilities
        assert value(hub) == MediaPlayer(state="idle", volume=70)

    async def test_a_device_named_like_a_soloist_player_is_not_a_web_player(self, hub: Hub) -> None:
        # Without the Soloist API key the Soloist does not run, but its name is still taken.
        await add(hub, players=[{"id": "desk", "name": "pc"}])
        await eventually(lambda: value(hub) is not None)

        assert name(hub, "spotify.pc") is None
        assert name(hub, "spotify.desk") == "pc"
        assert name(hub, "spotify.living_room_tv") == "Living room TV"

    async def test_what_plays_on_the_phone_shows(self, hub: Hub, connect: FakeConnect) -> None:
        connect.play(TRACKS[1], PLAYLIST)
        connect.progress_ms = 30_000
        await add(hub)
        await eventually(lambda: (v := value(hub)) is not None and v.state == "playing")

        found = value(hub)
        assert found is not None
        assert found.item == MediaItem(
            id=f"{LIB}:{PLAYLIST}|{TRACKS[1]}",
            source=LIB,
            kind="track",
            title="Track 2",
            subtitle="Nina Simone",
            image=COVER,
            duration=200.0,
        )
        assert (found.position, found.duration, found.volume) == (30.0, 200.0, 70)
        tv = value(hub, "spotify.living_room_tv")
        assert tv == MediaPlayer(state="idle", volume=20)

    async def test_polling_follows_playback_and_a_device_that_leaves(
        self, hub: Hub, connect: FakeConnect, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr("shelter_spotify.POLL", 0.01)
        monkeypatch.setattr(web_players, "DEVICES_POLL", 0.2)
        await add(hub)
        await eventually(lambda: value(hub) is not None)

        connect.play(TRACKS[0], PLAYLIST)
        await eventually(lambda: (v := value(hub)) is not None and v.state == "playing")

        connect.play(TRACKS[0], PLAYLIST, device="dev-tv")
        await eventually(lambda: (v := value(hub)) is not None and v.state == "idle")
        assert (v := value(hub, "spotify.living_room_tv")) is not None and v.state == "playing"

        connect.devices = [d for d in connect.devices if d.get("id") != PHONE_ID]
        await eventually(lambda: status(hub) == "offline")

    async def test_a_player_keeps_its_id_and_is_offline_while_spotify_does_not_list_it(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.devices = []

        await restart(running)

        assert name(running, PHONE) == "Pixel 8"
        await eventually(lambda: status(running) == "offline")
        connect.devices = [{"id": "dev-phone-2", "name": "pixel 8", "volume_percent": 10}]
        await restart(running)
        await eventually(lambda: value(running) == MediaPlayer(state="idle", volume=10))
        assert name(running, "spotify.pixel_8_2") is None

    async def test_a_kept_player_named_like_a_soloist_now_is_dropped(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        await running.connections.change(
            "spotify",
            {
                "client_id": CLIENT_ID,
                "refresh_token": "saved",
                "players": [{"id": "phone", "name": "Pixel 8"}],
            },
        )
        connect.devices = []
        await eventually(lambda: name(running, "spotify.phone") == "Pixel 8")

        assert name(running, PHONE) is None

    async def test_without_other_devices_none_is_listed_and_the_kept_ones_go(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        account: dict[str, JsonValue] = {"client_id": CLIENT_ID, "refresh_token": "saved"}
        await running.connections.change("spotify", account | {"other_devices": False})
        await eventually(lambda: name(running, PHONE) is None)
        asked = len(connect.requests)
        await restart(running)
        assert not [r for r in connect.requests[asked:] if "/player" in r.url.path]

        connect.devices = []
        await running.connections.change("spotify", account)
        await eventually(lambda: name(running, "spotify.library") is not None)
        assert name(running, PHONE) is None


class TestPage:
    async def test_the_page_shows_the_library_and_every_player_to_guests(
        self, running: Hub
    ) -> None:
        _, connection = running.operations.target(LIB)
        (page,) = connection.pages()

        assert (page.id, page.title, page.icon, page.guests) == (
            "music",
            "Spotify",
            "music-notes",
            True,
        )
        assert list(page.entities) == ["library", "pixel_8", "pc", "living_room_tv"]
        assert list(page.queries) == ["home", "browse", "search", "detail", "queue"]


class TestControls:
    async def test_a_track_plays_on_the_phone(self, running: Hub, connect: FakeConnect) -> None:
        await run(running, "media.play", GUEST, item=f"{LIB}:{TRACKS[2]}")

        assert connect.commands() == [
            ("PUT", f"/me/player/play?device_id={PHONE_ID}", {"uris": [TRACKS[2]]})
        ]
        found = value(running)
        assert found is not None and found.state == "playing"
        assert found.item is not None and found.item.id == f"{LIB}:{TRACKS[2]}"

    async def test_a_track_inside_a_playlist_plays_the_playlist_from_it(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        await run(running, "media.play", item=f"{LIB}:{PLAYLIST}|{TRACKS[1]}")
        await run(running, "media.play", item=f"{LIB}:{PLAYLIST}")

        assert [body for _, _, body in connect.commands()] == [
            {"context_uri": PLAYLIST, "offset": {"uri": TRACKS[1]}},
            {"context_uri": PLAYLIST},
        ]

    async def test_toggle_next_and_previous(self, running: Hub, connect: FakeConnect) -> None:
        connect.play(TRACKS[1], PLAYLIST)

        await run(running, "media.control", GUEST, command="toggle")
        assert (v := value(running)) is not None and v.state == "paused"
        await run(running, "media.control", command="toggle")
        assert (v := value(running)) is not None and v.state == "playing"
        await run(running, "media.control", command="next")
        assert (v := value(running)) is not None and v.item is not None
        assert v.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[2]}"
        await run(running, "media.control", command="previous")

        assert [(m, p.split("?")[0]) for m, p, _ in connect.commands()] == [
            ("PUT", "/me/player/pause"),
            ("PUT", "/me/player/play"),
            ("POST", "/me/player/next"),
            ("POST", "/me/player/previous"),
        ]
        assert connect.track == TRACKS[1]

    async def test_previous_well_into_a_track_or_on_the_first_restarts_it(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST)
        connect.progress_ms = 60_000
        await run(running, "media.control", command="previous")
        connect.play(TRACKS[0], PLAYLIST)
        await run(running, "media.control", command="previous")

        assert [p for _, p, _ in connect.commands()] == [
            f"/me/player/seek?position_ms=0&device_id={PHONE_ID}",
            f"/me/player/previous?device_id={PHONE_ID}",
            f"/me/player/seek?position_ms=0&device_id={PHONE_ID}",
        ]
        assert connect.track == TRACKS[0]

    async def test_play_on_an_idle_phone_resumes_the_accounts_playback_there(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        await run(running, "media.control", command="play")

        assert connect.commands() == [("PUT", f"/me/player/play?device_id={PHONE_ID}", None)]

    async def test_seek_volume_and_mute(self, running: Hub, connect: FakeConnect) -> None:
        connect.play(TRACKS[0])

        await run(running, "media.seek", position=42)
        assert connect.progress_ms == 42_000
        await run(running, "media.volume", level=30)
        assert (v := value(running)) is not None and v.volume == 30
        await run(running, "media.volume", muted=True)
        await run(running, "media.volume", muted=False)

        volumes = [p for _, p, _ in connect.commands() if "volume" in p]
        assert [p.split("&")[0] for p in volumes] == [
            "/me/player/volume?volume_percent=30",
            "/me/player/volume?volume_percent=0",
            "/me/player/volume?volume_percent=30",
        ]
        assert (v := value(running)) is not None and v.volume == 30

    async def test_shuffle_repeat_queue_and_activate(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        await run(running, "media.shuffle", GUEST, on=True)
        await run(running, "media.repeat", mode="context")
        await run(running, "spotify.add_to_queue", item=f"{LIB}:{PLAYLIST}|{TRACKS[0]}")
        await run(running, "spotify.activate")

        assert connect.commands() == [
            ("PUT", f"/me/player/shuffle?state=true&device_id={PHONE_ID}", None),
            ("PUT", f"/me/player/repeat?state=context&device_id={PHONE_ID}", None),
            ("POST", f"/me/player/queue?uri={quote(TRACKS[0])}&device_id={PHONE_ID}", None),
            ("PUT", "/me/player", {"device_ids": [PHONE_ID], "play": False}),
        ]
        assert connect.device == PHONE_ID

    async def test_shuffle_and_repeat_show_in_the_state_after_a_change(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[0], PLAYLIST)

        await run(running, "media.shuffle", on=True)
        assert (v := value(running)) is not None and (v.shuffle, v.repeat) == (True, "off")
        await run(running, "media.repeat", mode="context")
        assert (v := value(running)) is not None and (v.shuffle, v.repeat) == (True, "context")

    async def test_the_queue_lists_the_tracks_that_play_next_on_the_phone(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST)

        page = await running.operations.run("spotify.queue", {"player": PHONE}, GUEST)

        assert isinstance(page, MediaPage)
        assert [i.id for i in page.items] == [f"{LIB}:{TRACKS[2]}", f"{LIB}:{TRACKS[0]}"]

    async def test_the_accounts_queue_is_not_the_phones_while_it_plays_elsewhere(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST, device="dev-tv")

        page = await running.operations.run("spotify.queue", {"player": PHONE}, OWNER)

        assert isinstance(page, MediaPage) and page.items == ()
        assert not [r for r in connect.requests if r.url.path == "/v1/me/player/queue"]

    async def test_a_phone_that_has_left_is_unavailable_and_goes_offline(
        self, running: Hub, connect: FakeConnect
    ) -> None:
        connect.devices = []

        with pytest.raises(ConnectionUnavailable, match="Spotify isn't running on Pixel 8"):
            await run(running, "media.control", command="pause")
        assert status(running) == "offline"
        with pytest.raises(ConnectionUnavailable, match="Spotify isn't running on Pixel 8"):
            await run(running, "media.play", item=f"{LIB}:{TRACKS[0]}")
