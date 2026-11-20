"""The jellyfin plugin in a real hub, against a double of the Jellyfin HTTP API."""

import asyncio
import json
import re
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.connections import ConnectionInfo
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.uis import find_ui
from shelter_core import InvalidArguments, NotFound, PermissionDenied, Ref
from shelter_core.media import MediaPage, MediaSource, PlayerProfile, PlayState, StreamRequest
from shelter_jellyfin import PLUGIN, WARM_TIMEOUT, Jellyfin
from shelter_jellyfin import progress as progress_module

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
URL = "http://jellyfin.test:8096"
LAN = "http://10.0.0.5:8096"
SETTINGS: dict[str, JsonValue] = {"url": URL, "stream_url": LAN, "password": "secret"}
LIB = "jellyfin.library"
USER = "0" * 32
MOVIES, SHOWS = "1" * 32, "2" * 32
SERIES, SEASON, EPISODE = "3" * 32, "4" * 32, "5" * 32
FILM = "6" * 32
PROFILE = PlayerProfile(
    name="webOS", containers=("mp4", "mkv"), video_codecs=("h264",), audio_codecs=("aac",)
)

type Json = dict[str, Any]


def movie(n: int) -> Json:
    return {
        "Id": f"{n:032x}" if n else FILM,
        "Name": f"Film {n}" if n else "The 400 Blows",
        "Type": "Movie",
        "ProductionYear": 1959,
        "RunTimeTicks": 5940 * 10_000_000,
        "ImageTags": {"Primary": "abc123"},
        "UserData": {"PlaybackPositionTicks": 600 * 10_000_000, "Played": False},
    }


EPISODE_DTO: Json = {
    "Id": EPISODE,
    "Name": "Pilot",
    "Type": "Episode",
    "ParentIndexNumber": 1,
    "IndexNumber": 3,
    "SeriesName": "Twin Peaks",
    "SeriesId": SERIES,
    "SeriesPrimaryImageTag": "fe",
    "UserData": {"Played": True},
}
SEASON_DTO: Json = {"Id": SEASON, "Name": "Season 1", "Type": "Season", "SeriesName": "Twin Peaks"}
SERIES_DTO: Json = {"Id": SERIES, "Name": "Twin Peaks", "Type": "Series"}
VIEWS: list[Json] = [
    {"Id": MOVIES, "Name": "Movies", "CollectionType": "movies", "ImageTags": {"Primary": "1f"}},
    {"Id": SHOWS, "Name": "Shows", "CollectionType": "tvshows"},
]


def playback(
    *, direct: bool = True, default_subtitle: int | None = 2, picture: bool = False
) -> Json:
    streams: list[Json] = [
        {"Index": 0, "Type": "Video"},
        {"Index": 1, "Type": "Audio", "DisplayTitle": "English AAC", "Language": "eng"},
        {
            "Index": 2,
            "Type": "Subtitle",
            "DisplayTitle": "French",
            "Language": "fre",
            "DeliveryMethod": "Encode" if picture else "External",
            "DeliveryUrl": None if picture else f"/Videos/{FILM}/Subtitles/2/0/Stream.vtt?ApiKey=",
        },
    ]
    source: Json = {
        "Id": "ms1",
        "Container": "mkv",
        "SupportsDirectPlay": direct,
        "MediaStreams": streams,
        "DefaultAudioStreamIndex": 1,
        "DefaultSubtitleStreamIndex": default_subtitle,
    }
    if not direct:
        source["TranscodingUrl"] = f"/videos/{FILM}/master.m3u8?MediaSourceId=ms1"
    return {"MediaSources": [source], "PlaySessionId": "ps1"}


class FakeJellyfin:
    """The server: a small catalog, one user, and every request kept."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.password = "secret"
        self.token = ""
        self.logins = 0
        self.films = [movie(n) for n in range(61)]
        self.resume: list[Json] = [self.films[0]]
        self.playback = playback()
        self.playback_bodies: list[Json] = []
        self.reports: list[tuple[str, Json]] = []
        self.down = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("connection refused", request=request)
        path, q = request.url.path, request.url.params
        if path == "/Users/AuthenticateByName":
            if json.loads(request.content)["Pw"] != self.password:
                return httpx.Response(401)
            self.logins += 1
            self.token = f"token{self.logins}"
            return httpx.Response(200, json={"AccessToken": self.token, "User": {"Id": USER}})
        if f'Token="{self.token}"' not in request.headers.get("authorization", ""):
            return httpx.Response(401)
        return self._route(request.method, path, q, request)

    def _route(
        self, method: str, path: str, q: httpx.QueryParams, request: httpx.Request
    ) -> httpx.Response:
        if path == "/System/Info/Public":
            return httpx.Response(200, json={"ServerName": "Den", "Version": "10.10.3"})
        if path == "/UserViews":
            return httpx.Response(200, json={"Items": VIEWS})
        if path == "/UserItems/Resume":
            return httpx.Response(200, json={"Items": self.resume[: int(q["limit"])]})
        if path == "/Items/Latest":
            return httpx.Response(200, json=[self.films[1], self.films[1], self.films[2]])
        if path == "/Shows/NextUp":
            return httpx.Response(200, json={"Items": [EPISODE_DTO]})
        if path == "/Items":
            return self._items(q)
        if m := re.fullmatch(r"/Items/(\w+)/Images/Primary", path):
            body = f"jpeg {m[1]} {q['tag']} {q.get('maxWidth')}".encode()
            return httpx.Response(200, content=body, headers={"content-type": "image/jpeg"})
        if m := re.fullmatch(r"/Items/(\w+)/PlaybackInfo", path):
            self.playback_bodies.append(json.loads(request.content))
            return httpx.Response(200, json=self.playback)
        if m := re.fullmatch(r"/Items/(\w+)", path):
            found = self._by_id(m[1])
            return httpx.Response(200, json=found) if found else httpx.Response(404)
        if path.startswith("/Sessions/Playing"):
            self.reports.append((path, json.loads(request.content)))
            return httpx.Response(204)
        if path.startswith("/Videos/"):
            return httpx.Response(200, text="WEBVTT")
        return httpx.Response(404)

    def _by_id(self, item: str) -> Json | None:
        every = [*self.films, EPISODE_DTO, SEASON_DTO, SERIES_DTO]
        return next((d for d in every if d["Id"] == item), None)

    def _items(self, q: httpx.QueryParams) -> httpx.Response:
        if "searchTerm" in q:
            found = [d for d in self.films if q["searchTerm"] in d["Name"]]
        elif q.get("ParentId") == MOVIES:
            found = self.films
        elif q.get("ParentId") == SHOWS:
            found = [SERIES_DTO]
        elif q.get("ParentId") == SERIES:
            found = [SEASON_DTO]
        elif q.get("ParentId") == SEASON:
            found = [EPISODE_DTO]
        else:
            found = []
        start, limit = int(q.get("StartIndex", 0)), int(q.get("Limit", 100))
        return httpx.Response(
            200, json={"Items": found[start : start + limit], "TotalRecordCount": len(found)}
        )

    def report_paths(self) -> list[str]:
        return [path for path, _ in self.reports]


@pytest.fixture
def server() -> FakeJellyfin:
    return FakeJellyfin()


@pytest.fixture
async def hub(tmp_path: Path, server: FakeJellyfin) -> AsyncIterator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    hub = Hub(config=Config(), paths=paths, plugins=[PLUGIN], transport=httpx.MockTransport(server))
    async with hub.running():
        yield hub


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.connections.get("jellyfin")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


@pytest.fixture
async def running(hub: Hub) -> Hub:
    await hub.connections.add("jellyfin", SETTINGS)
    info = await settled(hub)
    assert info.status == "running", info.problem
    return hub


async def browse(hub: Hub, caller: Caller = OWNER, **args: JsonValue) -> MediaPage:
    page = await hub.operations.run("media.browse", {"source": LIB, **args}, caller)
    assert isinstance(page, MediaPage)
    return page


def connection(hub: Hub) -> tuple[Ref[MediaSource], Jellyfin]:
    entity, instance = hub.operations.target(LIB)
    assert isinstance(instance, Jellyfin)
    return Ref(entity), instance


async def eventually(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


class TestStart:
    async def test_the_library_is_a_media_source_everyone_at_home_sees(self, running: Hub) -> None:
        state = running.state.get(LIB)
        assert state is not None
        assert state.value == MediaSource(server="Den (Jellyfin 10.10.3)")
        entity, _ = running.operations.target(LIB)
        assert (entity.name, entity.guests) == ("Jellyfin", True)
        assert entity.capabilities == {"browse", "search", "stream"}

    async def test_the_hub_keeps_one_device_id_across_restarts(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        await running.connections.set_enabled("jellyfin", False)
        await running.connections.set_enabled("jellyfin", True)
        assert (await settled(running)).status == "running"

        logins = [r for r in server.requests if r.url.path == "/Users/AuthenticateByName"]
        ids = {re.findall(r'DeviceId="([^"]+)"', r.headers["authorization"])[0] for r in logins}
        assert len(logins) == 2
        assert len(ids) == 1
        assert ids.pop().startswith("shelter-hub-")

    async def test_a_wrong_password_fails_the_start_with_the_reason(
        self, hub: Hub, server: FakeJellyfin
    ) -> None:
        server.password = "other"
        await hub.connections.add("jellyfin", SETTINGS)

        info = await settled(hub)
        assert info.status == "error"
        assert info.problem is not None
        assert "Jellyfin refused the login for 'shelter'" in info.problem

    async def test_an_unreachable_server_fails_the_start(
        self, hub: Hub, server: FakeJellyfin
    ) -> None:
        server.down = True
        await hub.connections.add("jellyfin", SETTINGS)

        info = await settled(hub)
        assert info.status == "error"
        assert info.problem is not None
        assert "Jellyfin cannot be reached" in info.problem


class TestBrowse:
    async def test_the_top_level_has_the_shelves_and_the_libraries(self, running: Hub) -> None:
        page = await browse(running)

        assert (page.source, page.node, page.title) == (LIB, None, "Jellyfin")
        assert [(i.id, i.title, i.kind) for i in page.items] == [
            (f"{LIB}:resume", "Continue watching", "folder"),
            (f"{LIB}:latest", "Recently added", "folder"),
            (f"{LIB}:nextup", "Next up", "folder"),
            (f"{LIB}:view:{MOVIES}", "Movies", "folder"),
            (f"{LIB}:view:{SHOWS}", "Shows", "folder"),
        ]
        assert page.items[3].image == f"{MOVIES}/Primary/1f"
        assert all(i.browsable and not i.playable for i in page.items)

    async def test_continue_watching_shows_only_when_something_was_started(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.resume = []
        page = await browse(running)
        assert f"{LIB}:resume" not in [i.id for i in page.items]

    async def test_a_movie_library_lists_films_with_artwork_and_progress_in_pages(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        node = f"{LIB}:view:{MOVIES}"
        page = await browse(running, node=node)

        assert (page.node, page.title, page.next) == (node, "Movies", "60")
        assert len(page.items) == 60
        film = page.items[0]
        assert (film.id, film.title, film.subtitle, film.kind) == (
            f"{LIB}:item:{FILM}",
            "The 400 Blows",
            "1959",
            "movie",
        )
        assert (film.image, film.duration, film.resume) == (f"{FILM}/Primary/abc123", 5940, 600)
        assert film.playable and not film.browsable
        query = server.requests[-1].url.params
        assert (query["Recursive"], query["IncludeItemTypes"]) == ("true", "Movie")

        rest = await browse(running, node=node, cursor="60")
        assert ([i.title for i in rest.items], rest.next) == (["Film 60"], None)

    async def test_a_series_opens_into_seasons_and_episodes(self, running: Hub) -> None:
        shows = await browse(running, node=f"{LIB}:view:{SHOWS}")
        series = shows.items[0]
        assert (series.kind, series.browsable, series.playable) == ("series", True, False)

        seasons = await browse(running, node=series.id)
        assert (seasons.title, seasons.items[0].subtitle) == ("Twin Peaks", "Twin Peaks")
        episodes = await browse(running, node=seasons.items[0].id)
        episode = episodes.items[0]
        assert (episode.kind, episode.subtitle, episode.played) == (
            "episode",
            "S1 E3 · Twin Peaks",
            True,
        )
        assert episode.image == f"{SERIES}/Primary/fe"

    async def test_recently_added_lists_each_item_once(self, running: Hub) -> None:
        page = await browse(running, node=f"{LIB}:latest")
        assert (page.title, [i.title for i in page.items]) == (
            "Recently added",
            ["Film 1", "Film 2"],
        )

    @pytest.mark.parametrize(
        "node",
        [f"{LIB}:item:nothex", f"{LIB}:view:{'7' * 31}", f"{LIB}:other", f"other.lib:item:{FILM}"],
    )
    async def test_a_node_that_is_not_one_of_its_ids_is_refused(
        self, running: Hub, node: str
    ) -> None:
        with pytest.raises(InvalidArguments):
            await browse(running, node=node)

    async def test_an_unknown_library_is_not_found(self, running: Hub) -> None:
        with pytest.raises(NotFound, match="no Jellyfin library"):
            await browse(running, node=f"{LIB}:view:{'7' * 32}")

    async def test_a_guest_browses_and_searches(self, running: Hub) -> None:
        assert (await browse(running, GUEST)).items

        page = await running.operations.run(
            "media.search", {"source": LIB, "query": "Film 5"}, GUEST
        )
        assert isinstance(page, MediaPage)
        assert (page.title, page.items[0].title) == ("Film 5", "Film 5")

    async def test_a_guest_does_not_browse_a_library_the_owner_hid(self, running: Hub) -> None:
        await running.connections.set_guests(LIB, False)
        with pytest.raises(PermissionDenied):
            await browse(running, GUEST)

    async def test_a_revoked_token_logs_in_again(self, running: Hub, server: FakeJellyfin) -> None:
        server.token = "revoked"
        # The top level asks two things at once: both get a 401, one logs in again.
        assert (await browse(running)).items
        assert server.logins == 2


class TestImages:
    async def test_artwork_is_served_and_cached_by_the_hub(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        ref = f"{FILM}/Primary/abc123"
        image = await running.media.image(LIB, ref, 200, "guest")
        again = await running.media.image(LIB, ref, 200, "guest")

        assert image == again
        assert (image.data, image.content_type) == (
            f"jpeg {FILM} abc123 320".encode(),
            "image/jpeg",
        )
        fetched = [r for r in server.requests if "/Images/" in r.url.path]
        assert len(fetched) == 1

    @pytest.mark.parametrize("ref", ["../System/Info", f"{FILM}/Logo/abc", f"{FILM}/Primary/x y"])
    async def test_a_ref_that_is_not_an_image_ref_is_not_found(
        self, running: Hub, server: FakeJellyfin, ref: str
    ) -> None:
        with pytest.raises(NotFound):
            await running.media.image(LIB, ref, None, "owner")
        assert not [r for r in server.requests if "/Images/" in r.url.path]


class TestStream:
    async def test_a_file_the_player_decodes_plays_directly_from_the_lan_address(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        source, jellyfin = connection(running)
        request = StreamRequest(item=f"{LIB}:item:{FILM}", profile=PROFILE)

        stream = await jellyfin.stream(source, request)

        assert stream.url == (
            f"{LAN}/Videos/{FILM}/stream?static=true&MediaSourceId=ms1&PlaySessionId=ps1"
            f"&ApiKey={server.token}"
        )
        assert (stream.mime, stream.transcoded, stream.start) == ("video/x-matroska", False, 600)
        assert stream.session == "ps1|ms1|DirectPlay"
        assert stream.item is not None and stream.item.title == "The 400 Blows"
        assert [(t.id, t.label, t.language) for t in stream.audio_tracks] == [
            ("1", "English AAC", "eng")
        ]
        assert (stream.audio_track, stream.subtitle) == ("1", "2")
        subtitle = f"/Videos/{FILM}/Subtitles/2/0/Stream.vtt?ApiKey={server.token}"
        assert stream.subtitles[0].url == LAN + subtitle
        body = server.playback_bodies[0]
        assert (body["StartTimeTicks"], body["DeviceProfile"]["Name"]) == (6_000_000_000, "webOS")
        # The chosen subtitle is asked for now, so Jellyfin has extracted it when the TV asks.
        await eventually(lambda: any(r.url.path.endswith("Stream.vtt") for r in server.requests))
        warm = next(r for r in server.requests if r.url.path.endswith("Stream.vtt"))
        assert warm.extensions["timeout"]["read"] == WARM_TIMEOUT

    async def test_a_start_and_tracks_given_by_the_player_are_passed_on(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        source, jellyfin = connection(running)
        request = StreamRequest(
            item=f"{LIB}:item:{FILM}", profile=PROFILE, start=0, audio_track="1", subtitle="off"
        )

        stream = await jellyfin.stream(source, request)

        body = server.playback_bodies[0]
        assert (body["StartTimeTicks"], body["AudioStreamIndex"]) == (0, 1)
        assert body["SubtitleStreamIndex"] == -1
        assert (stream.start, stream.subtitle) == (0, None)

    async def test_a_picture_subtitle_is_burned_into_a_transcode(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.playback = playback(direct=False, picture=True)
        source, jellyfin = connection(running)

        stream = await jellyfin.stream(
            source, StreamRequest(item=f"{LIB}:item:{FILM}", profile=PROFILE)
        )

        assert server.playback_bodies[1]["SubtitleStreamIndex"] == 2
        assert (
            stream.url == f"{LAN}/videos/{FILM}/master.m3u8?MediaSourceId=ms1&ApiKey={server.token}"
        )
        assert (stream.mime, stream.transcoded) == ("application/vnd.apple.mpegurl", True)
        assert stream.session == "ps1|ms1|Transcode"
        assert stream.subtitles[0].url is None

    async def test_a_series_is_not_played(self, running: Hub) -> None:
        source, jellyfin = connection(running)
        request = StreamRequest(item=f"{LIB}:item:{SERIES}", profile=PROFILE)
        with pytest.raises(InvalidArguments, match="only browsed"):
            await jellyfin.stream(source, request)


class TestProgress:
    async def report(
        self,
        hub: Hub,
        position: float,
        state: PlayState,
        session: str | None = "ps1|ms1|DirectPlay",
    ) -> None:
        source, jellyfin = connection(hub)
        await jellyfin.progress(source, f"{LIB}:item:{FILM}", position, state, session)

    async def test_a_playback_is_reported_started_paused_seeked_and_stopped(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        await self.report(running, 600, "playing")
        await self.report(running, 600.5, "playing")  # less than REPORT_EVERY later: not sent
        await self.report(running, 601, "paused")
        await self.report(running, 1800, "paused")
        await self.report(running, 1800, "stopped")

        assert server.report_paths() == [
            "/Sessions/Playing",
            "/Sessions/Playing/Progress",
            "/Sessions/Playing/Progress",
            "/Sessions/Playing/Stopped",
        ]
        start, pause, seek, stop = (body for _, body in server.reports)
        assert (start["ItemId"], start["MediaSourceId"], start["PlaySessionId"]) == (
            FILM,
            "ms1",
            "ps1",
        )
        assert (start["PositionTicks"], start["PlayMethod"]) == (6_000_000_000, "DirectPlay")
        assert (pause["EventName"], pause["IsPaused"]) == ("pause", True)
        assert seek["PositionTicks"] == 18_000_000_000
        assert stop["PositionTicks"] == 18_000_000_000

    async def test_while_playing_progress_is_sent_every_interval(
        self, running: Hub, server: FakeJellyfin, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        await self.report(running, 10, "playing")
        monkeypatch.setattr(progress_module, "REPORT_EVERY", 0.0)
        await self.report(running, 10.1, "playing")

        assert server.report_paths()[-1] == "/Sessions/Playing/Progress"
        assert server.reports[-1][1]["EventName"] == "timeupdate"

    async def test_a_session_it_did_not_hand_out_is_not_reported(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        await self.report(running, 10, "playing", session=None)
        await self.report(running, 10, "playing", session="something else")
        assert server.reports == []

    async def test_a_failed_report_does_not_fail_the_player(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.down = True
        await self.report(running, 10, "playing")

    async def test_an_item_of_another_source_is_refused(self, running: Hub) -> None:
        source, jellyfin = connection(running)
        with pytest.raises(InvalidArguments):
            await jellyfin.progress(source, f"other.lib:item:{FILM}", 1, "playing", None)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
