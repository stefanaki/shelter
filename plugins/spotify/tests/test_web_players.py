"""Other Spotify Connect devices as players, in a real hub, against a double of the Web
API's device list and player calls."""

import json
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
import pytest
from pydantic import JsonValue
from shelter_core import Caller, ConnectionUnavailable
from shelter_media import MediaItem, MediaPage, PlayerFeatures, PlayerState
from shelter_spotify import PLUGIN, web_driver, web_players
from shelter_spotify import connection as connection_module
from supervision import GUEST, OWNER, SupervisedHub, supervising, until

CLIENT_ID = "c" * 32
LIB = "spotify.library"
PHONE = "spotify.pixel_8"
PHONE_ID = "dev-phone"
COVER = "ab67616d0000b273" + "1" * 24
# What a Connect device does; it shows no spectrum, since it plays elsewhere.
CONNECT = PlayerFeatures(seek=True, skip=True)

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
async def hub(tmp_path: Path, connect: FakeConnect) -> AsyncIterator[SupervisedHub]:
    transport = httpx.MockTransport(connect)
    async with supervising(
        tmp_path, [PLUGIN], public_url="https://hub.example", transport=transport
    ) as hub:
        yield hub


async def eventually(check: Callable[[], bool]) -> None:
    async def checked() -> bool:
        return check()

    await until(checked)


async def add(hub: SupervisedHub, **more: JsonValue) -> None:
    values: dict[str, JsonValue] = {"client_id": CLIENT_ID, "refresh_token": "saved"}
    await hub.supervisor.add("spotify", values | more)
    await hub.until_status("spotify", "running")


async def restart(hub: SupervisedHub) -> None:
    await hub.supervisor.set_enabled("spotify", False)
    await hub.supervisor.set_enabled("spotify", True)
    await hub.until_status("spotify", "running")


def name(hub: SupervisedHub, entity_id: str) -> str | None:
    """The entity's name, or None while the running connection has no such entity."""
    connection = hub.supervisor.running("spotify")
    if connection is None:
        return None
    entity = connection.entities.get(entity_id.removeprefix("spotify."))
    return entity.name if entity else None


def idle(volume: int) -> PlayerState:
    return PlayerState(state="idle", volume=volume, features=CONNECT)


def value(hub: SupervisedHub, entity: str = PHONE) -> PlayerState | None:
    """The player's value while it is live."""
    state = hub.registry.state(entity)
    if state is None or state.status != "live":
        return None
    assert isinstance(state.value, PlayerState)
    return state.value


def status(hub: SupervisedHub, entity: str = PHONE) -> str | None:
    state = hub.registry.state(entity)
    return state.status if state else None


async def run(hub: SupervisedHub, op: str, caller: Caller = OWNER, **args: JsonValue) -> object:
    return await hub.call(PHONE, op, args, caller)


@pytest.fixture
async def running(hub: SupervisedHub) -> SupervisedHub:
    """A logged-in account; Spotify lists the phone, which plays nothing."""
    await add(hub)
    await eventually(lambda: value(hub) == idle(70))
    return hub


class TestDiscovery:
    async def test_a_phone_running_spotify_shows_as_a_player(
        self, hub: SupervisedHub, connect: FakeConnect, tmp_path: Path
    ) -> None:
        await add(hub, ignore=["living room tv"])
        await eventually(lambda: value(hub) is not None)

        assert (name(hub, PHONE), name(hub, "spotify.pc")) == ("Pixel 8", "PC")
        assert name(hub, "spotify.living_room_tv") is None  # ignored
        assert name(hub, "spotify.restricted") is None  # no id: it cannot be driven
        info = hub.registry.info(PHONE)
        assert info is not None
        assert info.guests
        assert info.types == ("spotify.player", "media.player")
        assert value(hub) == idle(70)

    async def test_a_device_named_like_a_soloist_player_is_not_a_web_player(
        self, hub: SupervisedHub
    ) -> None:
        # Without the Soloist API key the Soloist does not run, but its name is still taken.
        await add(hub, players=[{"id": "desk", "name": "pc"}])
        await eventually(lambda: value(hub) is not None)

        assert name(hub, "spotify.pc") is None
        assert name(hub, "spotify.desk") == "pc"
        assert name(hub, "spotify.living_room_tv") == "Living room TV"

    async def test_what_plays_on_the_phone_shows(
        self, hub: SupervisedHub, connect: FakeConnect
    ) -> None:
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
        assert tv == idle(20)

    async def test_polling_follows_playback_and_a_device_that_leaves(
        self, hub: SupervisedHub, connect: FakeConnect, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(connection_module, "POLL", 0.01)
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
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.devices = []

        await restart(running)

        assert name(running, PHONE) == "Pixel 8"
        await eventually(lambda: status(running) == "offline")
        connect.devices = [{"id": "dev-phone-2", "name": "pixel 8", "volume_percent": 10}]
        await restart(running)
        await eventually(lambda: value(running) == idle(10))
        assert name(running, "spotify.pixel_8_2") is None

    async def test_a_kept_player_named_like_a_soloist_now_is_dropped(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        await running.supervisor.change(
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
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        account: dict[str, JsonValue] = {"client_id": CLIENT_ID, "refresh_token": "saved"}
        await running.supervisor.change("spotify", account | {"other_devices": False})
        await eventually(lambda: name(running, PHONE) is None)
        asked = len(connect.requests)
        await restart(running)
        assert not [r for r in connect.requests[asked:] if "/player" in r.url.path]

        connect.devices = []
        await running.supervisor.change("spotify", account)
        await eventually(lambda: name(running, "spotify.library") is not None)
        assert name(running, PHONE) is None


class TestControls:
    async def test_a_track_plays_on_the_phone(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        await run(running, "media.player.play", GUEST, item=f"{LIB}:{TRACKS[2]}")

        assert connect.commands() == [
            ("PUT", f"/me/player/play?device_id={PHONE_ID}", {"uris": [TRACKS[2]]})
        ]
        found = value(running)
        assert found is not None and found.state == "playing"
        assert found.item is not None and found.item.id == f"{LIB}:{TRACKS[2]}"

    async def test_a_track_inside_a_playlist_plays_the_playlist_from_it(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        await run(running, "media.player.play", item=f"{LIB}:{PLAYLIST}|{TRACKS[1]}")
        await run(running, "media.player.play", item=f"{LIB}:{PLAYLIST}")

        assert [body for _, _, body in connect.commands()] == [
            {"context_uri": PLAYLIST, "offset": {"uri": TRACKS[1]}},
            {"context_uri": PLAYLIST},
        ]

    async def test_toggle_next_and_previous(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST)

        await run(running, "media.player.control", GUEST, command="toggle")
        assert (v := value(running)) is not None and v.state == "paused"
        await run(running, "media.player.control", command="toggle")
        assert (v := value(running)) is not None and v.state == "playing"
        await run(running, "media.player.control", command="next")
        assert (v := value(running)) is not None and v.item is not None
        assert v.item.id == f"{LIB}:{PLAYLIST}|{TRACKS[2]}"
        await run(running, "media.player.control", command="previous")

        assert [(m, p.split("?")[0]) for m, p, _ in connect.commands()] == [
            ("PUT", "/me/player/pause"),
            ("PUT", "/me/player/play"),
            ("POST", "/me/player/next"),
            ("POST", "/me/player/previous"),
        ]
        assert connect.track == TRACKS[1]

    async def test_previous_well_into_a_track_or_on_the_first_restarts_it(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST)
        connect.progress_ms = 60_000
        await run(running, "media.player.control", command="previous")
        connect.play(TRACKS[0], PLAYLIST)
        await run(running, "media.player.control", command="previous")

        assert [p for _, p, _ in connect.commands()] == [
            f"/me/player/seek?position_ms=0&device_id={PHONE_ID}",
            f"/me/player/previous?device_id={PHONE_ID}",
            f"/me/player/seek?position_ms=0&device_id={PHONE_ID}",
        ]
        assert connect.track == TRACKS[0]

    async def test_play_on_an_idle_phone_resumes_the_accounts_playback_there(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        await run(running, "media.player.control", command="play")

        assert connect.commands() == [("PUT", f"/me/player/play?device_id={PHONE_ID}", None)]

    async def test_seek_volume_and_mute(self, running: SupervisedHub, connect: FakeConnect) -> None:
        connect.play(TRACKS[0])

        await run(running, "media.player.seek", position=42)
        assert connect.progress_ms == 42_000
        await run(running, "media.player.volume", level=30)
        assert (v := value(running)) is not None and v.volume == 30
        await run(running, "media.player.volume", muted=True)
        await run(running, "media.player.volume", muted=False)

        volumes = [p for _, p, _ in connect.commands() if "volume" in p]
        assert [p.split("&")[0] for p in volumes] == [
            "/me/player/volume?volume_percent=30",
            "/me/player/volume?volume_percent=0",
            "/me/player/volume?volume_percent=30",
        ]
        assert (v := value(running)) is not None and v.volume == 30

    async def test_shuffle_repeat_queue_and_activate(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        await run(running, "media.player.shuffle", GUEST, on=True)
        await run(running, "media.player.repeat", mode="context")
        await run(running, "spotify.player.add_to_queue", item=f"{LIB}:{PLAYLIST}|{TRACKS[0]}")
        await run(running, "spotify.player.activate")

        assert connect.commands() == [
            ("PUT", f"/me/player/shuffle?state=true&device_id={PHONE_ID}", None),
            ("PUT", f"/me/player/repeat?state=context&device_id={PHONE_ID}", None),
            ("POST", f"/me/player/queue?uri={quote(TRACKS[0])}&device_id={PHONE_ID}", None),
            ("PUT", "/me/player", {"device_ids": [PHONE_ID], "play": False}),
        ]
        assert connect.device == PHONE_ID

    async def test_shuffle_and_repeat_show_in_the_state_after_a_change(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[0], PLAYLIST)

        await run(running, "media.player.shuffle", on=True)
        assert (v := value(running)) is not None and (v.shuffle, v.repeat) == (True, "off")
        await run(running, "media.player.repeat", mode="context")
        assert (v := value(running)) is not None and (v.shuffle, v.repeat) == (True, "context")

    async def test_the_queue_lists_the_tracks_that_play_next_on_the_phone(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST)

        page = await run(running, "spotify.player.queue", GUEST)

        assert isinstance(page, MediaPage)
        assert [i.id for i in page.items] == [f"{LIB}:{TRACKS[2]}", f"{LIB}:{TRACKS[0]}"]

    async def test_the_accounts_queue_is_not_the_phones_while_it_plays_elsewhere(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.play(TRACKS[1], PLAYLIST, device="dev-tv")

        page = await run(running, "spotify.player.queue")

        assert isinstance(page, MediaPage) and page.items == ()
        assert not [r for r in connect.requests if r.url.path == "/v1/me/player/queue"]

    async def test_a_phone_that_has_left_is_unavailable_and_goes_offline(
        self, running: SupervisedHub, connect: FakeConnect
    ) -> None:
        connect.devices = []

        with pytest.raises(ConnectionUnavailable, match="Spotify isn't running on Pixel 8"):
            await run(running, "media.player.control", command="pause")
        assert status(running) == "offline"
        with pytest.raises(ConnectionUnavailable, match="Spotify isn't running on Pixel 8"):
            await run(running, "media.player.play", item=f"{LIB}:{TRACKS[0]}")
