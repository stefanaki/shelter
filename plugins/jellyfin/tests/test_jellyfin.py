import asyncio
import json
import re
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from assembled import hub_paths, make_hub
from built_uis import at, build_ui
from live import NOTES, serve, started, synced
from pydantic import JsonValue, TypeAdapter
from shelter.discovery import installed
from shelter.hub import Hub
from shelter.supervisor import ConnectionInfo
from shelter.uis import find_ui
from shelter_core import Caller, InvalidArguments, NotFound, PermissionDenied
from shelter_jellyfin import PLUGIN
from shelter_jellyfin import progress as progress_module
from shelter_jellyfin.connection import WARM_TIMEOUT
from shelter_media import (
    Library,
    LibraryFeatures,
    LibraryState,
    MediaDetail,
    MediaPage,
    MediaSection,
    PlayerProfile,
    PlayState,
    StreamRequest,
    UrlStream,
)

WAIT = 5.0
OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "guest phone")
URL = "http://jellyfin.test:8096"
SETTINGS: dict[str, JsonValue] = {"url": URL, "password": "secret"}
LIB = "jellyfin.library"
USER = "0" * 32
MOVIES, SHOWS = "1" * 32, "2" * 32
SERIES, SEASON, EPISODE = "3" * 32, "4" * 32, "5" * 32
FILM = "6" * 32
SEASON2, EPISODE2, BOXSET, ACTOR = "8" * 32, "9" * 32, "a" * 32, "b" * 32
PROFILE = PlayerProfile(
    name="webOS", containers=("mp4", "mkv"), video_codecs=("h264",), audio_codecs=("aac",)
)
SECTIONS = TypeAdapter(tuple[MediaSection, ...])

type Json = dict[str, Any]


def movie(n: int) -> Json:
    return {
        "Id": f"{n:032x}" if n else FILM,
        "Name": f"Film {n}" if n else "The 400 Blows",
        "Type": "Movie",
        "ProductionYear": 1959,
        "RunTimeTicks": 5940 * 10_000_000,
        "ImageTags": {"Primary": "abc123"},
        "BackdropImageTags": ["bd1", "bd2"],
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
    "SeasonId": SEASON,
    "SeasonName": "Season 1",
    "ParentBackdropItemId": SERIES,
    "ParentBackdropImageTags": ["5e"],
    "UserData": {"Played": True},
}
EPISODE2_DTO: Json = {
    "Id": EPISODE2,
    "Name": "Laura's Secret Diary",
    "Type": "Episode",
    "ParentIndexNumber": 2,
    "IndexNumber": 1,
    "SeriesName": "Twin Peaks",
    "SeriesId": SERIES,
    "SeasonId": SEASON2,
    "SeasonName": "Season 2",
    "UserData": {"PlaybackPositionTicks": 300 * 10_000_000},
}
SEASON_DTO: Json = {"Id": SEASON, "Name": "Season 1", "Type": "Season", "SeriesName": "Twin Peaks"}
SERIES_DTO: Json = {
    "Id": SERIES,
    "Name": "Twin Peaks",
    "Type": "Series",
    "Overview": "A town with secrets.",
    "ProductionYear": 1990,
    "Genres": ["Mystery", "Drama"],
    "BackdropImageTags": ["5e"],
}
BOXSET_DTO: Json = {"Id": BOXSET, "Name": "Antoine Doinel", "Type": "BoxSet", "ChildCount": 2}
# Only GET /Items/<id> sends these.
FILM_DETAIL: Json = {
    "Overview": "A boy in Paris.",
    "Genres": ["Drama", "Crime"],
    "CommunityRating": 7.546,
    "OfficialRating": "PG",
    "People": [
        {
            "Id": ACTOR,
            "Name": "Jean-Pierre Léaud",
            "Role": "Antoine",
            "Type": "Actor",
            "PrimaryImageTag": "c0",
        },
        {"Id": "c" * 32, "Name": "François Truffaut", "Role": "", "Type": "Director"},
    ],
}
ROOT_DTO: Json = {"Id": "f" * 32, "Name": "Media Folders", "Type": "UserRootFolder"}
SHOWS_DTO: Json = {"Id": SHOWS, "Name": "Shows", "Type": "CollectionFolder"}
MOVIES_DTO: Json = {"Id": MOVIES, "Name": "Movies", "Type": "CollectionFolder"}
# GET /Items/<id>/Ancestors: the folders above an item, nearest first.
ANCESTORS: dict[str, list[Json]] = {
    EPISODE: [SEASON_DTO, SERIES_DTO, SHOWS_DTO, ROOT_DTO],
    SEASON: [SERIES_DTO, SHOWS_DTO, ROOT_DTO],
    SERIES: [SHOWS_DTO, ROOT_DTO],
    FILM: [MOVIES_DTO, ROOT_DTO],
}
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
        source["TranscodingUrl"] = f"/videos/{FILM}/master.m3u8?MediaSourceId=ms1&ApiKey=tk"
    return {"MediaSources": [source], "PlaySessionId": "ps1"}


# What Jellyfin sends of an item in a list only when `Fields` asks for it.
ASKED_FIELDS = ("Path", "ProviderIds")


def _asked(dto: Json, q: httpx.QueryParams) -> Json:
    fields = q.get("Fields", "").split(",")
    return {k: v for k, v in dto.items() if k not in ASKED_FIELDS or k in fields}


class FakeJellyfin:
    """The server: a small catalog, one user, and every request kept."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.password = "secret"
        self.token = ""
        self.logins = 0
        self.user: Json | None = {"Id": USER}
        self.films = [movie(n) for n in range(61)]
        self.resume: list[Json] = [self.films[0]]
        self.playback = playback()
        self.playback_bodies: list[Json] = []
        self.reports: list[tuple[str, Json]] = []
        self.played: dict[str, bool] = {}
        self.views = list(VIEWS)
        self.latest: list[Json] = []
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
            answer: Json = {"AccessToken": self.token}
            if self.user is not None:
                answer["User"] = self.user
            return httpx.Response(200, json=answer)
        if f'Token="{self.token}"' not in request.headers.get("authorization", ""):
            return httpx.Response(401)
        return self._route(request.method, path, q, request)

    def _route(
        self, method: str, path: str, q: httpx.QueryParams, request: httpx.Request
    ) -> httpx.Response:
        if path == "/System/Info/Public":
            return httpx.Response(200, json={"ServerName": "Den", "Version": "10.10.3"})
        if path == "/UserViews":
            return httpx.Response(200, json={"Items": self.views})
        if path == "/UserItems/Resume":
            return httpx.Response(200, json={"Items": self.resume[: int(q["limit"])]})
        if path == "/Items/Latest":
            latest = [self.films[1], self.films[1], self.films[2], *self.latest]
            found = [] if q.get("parentId") == SHOWS else latest
            return httpx.Response(200, json=[_asked(d, q) for d in found])
        if path == "/Shows/NextUp":
            return httpx.Response(200, json={"Items": [EPISODE_DTO]})
        if path == f"/Shows/{SERIES}/Episodes":
            return httpx.Response(200, json={"Items": [EPISODE_DTO, EPISODE2_DTO]})
        if m := re.fullmatch(r"/UserPlayedItems/(\w+)", path):
            self.played[m[1]] = method == "POST"
            return httpx.Response(200, json={"Played": self.played[m[1]]})
        if path == "/Items":
            return self._items(q)
        if m := re.fullmatch(r"/Items/(\w+)/Images/(?:Primary|Backdrop)", path):
            body = f"jpeg {m[1]} {q['tag']} {q.get('maxWidth')}".encode()
            return httpx.Response(200, content=body, headers={"content-type": "image/jpeg"})
        if m := re.fullmatch(r"/Items/(\w+)/PlaybackInfo", path):
            self.playback_bodies.append(json.loads(request.content))
            return httpx.Response(200, json=self.playback)
        if m := re.fullmatch(r"/Items/(\w+)/Ancestors", path):
            found = self._by_id(m[1])
            above = ANCESTORS.get(m[1], [ROOT_DTO])
            return httpx.Response(200, json=above) if found else httpx.Response(404)
        if m := re.fullmatch(r"/Items/(\w+)", path):
            found = self._by_id(m[1])
            return httpx.Response(200, json=found) if found else httpx.Response(404)
        if path.startswith("/Sessions/Playing"):
            self.reports.append((path, json.loads(request.content)))
            return httpx.Response(204)
        if path.lower().startswith("/videos/"):
            return self._video(path, request)
        return httpx.Response(404)

    def _video(self, path: str, request: httpx.Request) -> httpx.Response:
        if path.endswith(".vtt"):
            return httpx.Response(200, text="WEBVTT")
        if path.endswith("master.m3u8"):
            playlist = (
                "#EXTM3U\n"
                '#EXT-X-MEDIA:TYPE=SUBTITLES,URI="subs.m3u8?api_key=tk",NAME="en"\n'
                "#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?a=1&api_key=tk\n"
            )
            return httpx.Response(
                200, text=playlist, headers={"content-type": "application/x-mpegURL"}
            )
        if path.endswith("main.m3u8"):
            playlist = "#EXTM3U\n#EXTINF:6.0,\nhls1/main/0.mp4?api_key=tk&b=2\n#EXT-X-ENDLIST\n"
            return httpx.Response(
                200, text=playlist, headers={"content-type": "application/vnd.apple.mpegurl"}
            )
        start, end = map(int, request.headers["range"].removeprefix("bytes=").split("-"))
        headers = {
            "content-type": "video/x-matroska",
            "content-range": f"bytes {start}-{end}/100",
            "accept-ranges": "bytes",
            "x-powered-by": "Jellyfin",
        }
        return httpx.Response(206, content=bytes(range(start, end + 1)), headers=headers)

    def _by_id(self, item: str) -> Json | None:
        every = [*self.films, EPISODE_DTO, EPISODE2_DTO, SEASON_DTO, SERIES_DTO, BOXSET_DTO]
        found = next((d for d in every if d["Id"] == item), None)
        if found is None:
            return None
        if item in self.played:
            # Jellyfin forgets the position when an item is marked either way.
            found = found | {"UserData": {"Played": self.played[item]}}
        return found | FILM_DETAIL if item == FILM else found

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
        elif q.get("ParentId") == BOXSET:
            found = self.films[1:3]
        else:
            found = []
        if q.get("Filters") == "IsUnplayed":
            found = [d for d in found if not d.get("UserData", {}).get("Played")]
        start, limit = int(q.get("StartIndex", 0)), int(q.get("Limit", 100))
        return httpx.Response(
            200, json={"Items": found[start : start + limit], "TotalRecordCount": len(found)}
        )

    def items_asked(self) -> list[httpx.QueryParams]:
        return [r.url.params for r in self.requests if r.url.path == "/Items"]

    def report_paths(self) -> list[str]:
        return [path for path, _ in self.reports]


@pytest.fixture
def server() -> FakeJellyfin:
    return FakeJellyfin()


@pytest.fixture
async def hub(tmp_path: Path, server: FakeJellyfin) -> AsyncIterator[Hub]:
    hub = make_hub(hub_paths(tmp_path), [PLUGIN], transport=httpx.MockTransport(server))
    async with hub.running():
        yield hub


async def settled(hub: Hub) -> ConnectionInfo:
    async with asyncio.timeout(WAIT):
        while (info := await hub.supervisor.get("jellyfin")).status == "starting":  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return info


@pytest.fixture
async def running(hub: Hub) -> Hub:
    await hub.supervisor.add("jellyfin", SETTINGS)
    info = await settled(hub)
    assert info.status == "running", info.problem
    return hub


async def call(hub: Hub, op: str, caller: Caller = OWNER, **args: JsonValue) -> object:
    return await hub.operations.call(LIB, op, args, caller)


async def browse(hub: Hub, caller: Caller = OWNER, **args: JsonValue) -> MediaPage:
    page = await call(hub, "media.library.browse", caller, **args)
    assert isinstance(page, MediaPage)
    return page


async def search(hub: Hub, caller: Caller = OWNER, **args: JsonValue) -> MediaPage:
    page = await call(hub, "media.library.search", caller, **args)
    assert isinstance(page, MediaPage)
    return page


async def home(hub: Hub, caller: Caller = OWNER) -> list[MediaSection]:
    return list(SECTIONS.validate_python(await call(hub, "media.library.home", caller)))


async def detail(hub: Hub, item: str, caller: Caller = OWNER) -> MediaDetail:
    found = await call(hub, "media.library.detail", caller, item=item)
    assert isinstance(found, MediaDetail)
    return found


def library(hub: Hub) -> Library[LibraryState]:
    """The library as the media plugin reaches it."""
    return hub.proxies.get(Library, LIB)


async def stream_of(hub: Hub, request: StreamRequest) -> UrlStream:
    found = await library(hub).stream(request)
    assert isinstance(found, UrlStream)
    return found


async def eventually(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.01)


class TestStart:
    async def test_the_library_is_a_media_library_everyone_at_home_sees(self, running: Hub) -> None:
        state = running.registry.state(LIB)
        assert state is not None
        assert state.value == LibraryState(
            server="Den (Jellyfin 10.10.3)", features=LibraryFeatures(streams=True)
        )
        info = running.registry.info(LIB)
        assert info is not None
        assert (info.name, info.guests) == ("Jellyfin", True)
        assert info.types == ("jellyfin.library", "media.library", "media.stream_source")

    async def test_the_hub_keeps_one_device_id_across_restarts(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        await running.supervisor.set_enabled("jellyfin", False)
        await running.supervisor.set_enabled("jellyfin", True)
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
        await hub.supervisor.add("jellyfin", SETTINGS)

        info = await settled(hub)
        assert info.status == "error"
        assert info.problem is not None
        assert "Jellyfin refused the login for 'shelter'" in info.problem

    async def test_an_odd_login_answer_fails_the_start_without_its_token(
        self, hub: Hub, server: FakeJellyfin
    ) -> None:
        # pydantic would quote the whole answer, token and all, for the missing user.
        server.user = None
        await hub.supervisor.add("jellyfin", SETTINGS)

        info = await settled(hub)
        assert info.status == "error"
        assert info.problem is not None
        assert "Jellyfin sent an unexpected answer: User" in info.problem
        assert server.token not in info.problem

    async def test_an_unreachable_server_fails_the_start(
        self, hub: Hub, server: FakeJellyfin
    ) -> None:
        server.down = True
        await hub.supervisor.add("jellyfin", SETTINGS)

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

        assert (page.node, page.title, page.next, page.total) == (node, "Movies", "60", 61)
        assert len(page.items) == 60
        film = page.items[0]
        assert (film.id, film.title, film.subtitle, film.kind) == (
            f"{LIB}:item:{FILM}",
            "The 400 Blows",
            "1959",
            "movie",
        )
        assert (film.image, film.duration, film.resume) == (f"{FILM}/Primary/abc123", 5940, 600)
        assert film.backdrop == f"{FILM}/Backdrop/bd1"
        assert film.playable and not film.browsable
        query = server.requests[-1].url.params
        assert (query["Recursive"], query["IncludeItemTypes"]) == ("true", "Movie")

        rest = await browse(running, node=node, cursor="60")
        assert ([i.title for i in rest.items], rest.next, rest.total) == (["Film 60"], None, 61)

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
        assert episode.backdrop == f"{SERIES}/Backdrop/5e"

    async def test_recently_added_lists_each_item_once(self, running: Hub) -> None:
        page = await browse(running, node=f"{LIB}:latest")
        assert (page.title, [i.title for i in page.items]) == (
            "Recently added",
            ["Film 1", "Film 2"],
        )

    @pytest.mark.parametrize(
        ("sort", "sort_by", "sort_order"),
        [
            ("title", "SortName", "Ascending"),
            ("added", "DateCreated,SortName", "Descending,Ascending"),
            (
                "released",
                "ProductionYear,PremiereDate,SortName",
                "Descending,Descending,Ascending",
            ),
            ("rating", "CommunityRating,SortName", "Descending,Ascending"),
        ],
    )
    async def test_a_library_is_listed_in_the_order_asked(
        self, running: Hub, server: FakeJellyfin, sort: str, sort_by: str, sort_order: str
    ) -> None:
        page = await browse(running, node=f"{LIB}:view:{MOVIES}", sort=sort)

        assert len(page.items) == 60
        query = server.items_asked()[-1]
        assert (query["ParentId"], query["IncludeItemTypes"]) == (MOVIES, "Movie")
        assert (query["SortBy"], query["SortOrder"]) == (sort_by, sort_order)
        assert "Filters" not in query

    @pytest.mark.parametrize(
        ("node", "sort", "sort_by", "sort_order"),
        [
            (f"{LIB}:view:{MOVIES}", "title", "SortName", "Descending"),
            (f"{LIB}:view:{MOVIES}", "added", "DateCreated,SortName", "Ascending,Descending"),
            (f"{LIB}:view:{MOVIES}", None, "SortName", "Descending"),
            (
                f"{LIB}:item:{SERIES}",
                None,
                "ParentIndexNumber,IndexNumber,SortName",
                "Descending,Descending,Descending",
            ),
        ],
    )
    async def test_reverse_runs_the_order_the_other_way(
        self,
        running: Hub,
        server: FakeJellyfin,
        node: str,
        sort: str | None,
        sort_by: str,
        sort_order: str,
    ) -> None:
        await browse(running, node=node, sort=sort, reverse=True)

        query = server.items_asked()[-1]
        assert (query["SortBy"], query["SortOrder"]) == (sort_by, sort_order)

    async def test_unwatched_lists_only_what_was_not_watched(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.films[0]["UserData"] = {"Played": True}
        node = f"{LIB}:view:{MOVIES}"
        page = await browse(running, node=node, unwatched=True)

        assert "The 400 Blows" not in [i.title for i in page.items]
        query = server.items_asked()[-1]
        assert (query["Filters"], query["SortBy"]) == ("IsUnplayed", "SortName")
        assert "SortOrder" not in query
        # The next page keeps both.
        rest = await browse(running, node=node, cursor="60", sort="added", unwatched=True)
        assert rest.items == ()
        query = server.items_asked()[-1]
        assert (query["StartIndex"], query["Filters"], query["SortBy"]) == (
            "60",
            "IsUnplayed",
            "DateCreated,SortName",
        )

    async def test_a_folder_sorts_and_filters_its_children(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        page = await browse(running, node=f"{LIB}:item:{BOXSET}", sort="rating", unwatched=True)

        assert [i.title for i in page.items] == ["Film 1", "Film 2"]
        query = server.items_asked()[-1]
        assert (query["ParentId"], query["SortBy"], query["Filters"]) == (
            BOXSET,
            "CommunityRating,SortName",
            "IsUnplayed",
        )

    async def test_unsorted_lists_keep_the_server_order(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        await browse(running, node=f"{LIB}:view:{MOVIES}")
        await browse(running, node=f"{LIB}:item:{SERIES}")

        asked = [(q["SortBy"], "SortOrder" in q, "Filters" in q) for q in server.items_asked()]
        assert asked == [
            ("SortName", False, False),
            ("ParentIndexNumber,IndexNumber,SortName", False, False),
        ]

    @pytest.mark.parametrize("node", [None, f"{LIB}:resume", f"{LIB}:latest", f"{LIB}:nextup"])
    @pytest.mark.parametrize("asked", [{"sort": "added"}, {"reverse": True}, {"unwatched": True}])
    async def test_the_top_level_and_the_shelves_refuse_a_sort_or_filter(
        self, running: Hub, server: FakeJellyfin, node: str | None, asked: dict[str, JsonValue]
    ) -> None:
        before = len(server.requests)
        where: dict[str, JsonValue] = {"node": node} if node else {}
        with pytest.raises(InvalidArguments, match="can't be sorted or filtered"):
            await running.operations.call(LIB, "media.library.browse", where | asked, OWNER)
        assert len(server.requests) == before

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

        page = await search(running, GUEST, query="Film 5")
        assert (page.title, page.items[0].title) == ("Film 5", "Film 5")

    async def test_a_guest_does_not_browse_a_library_the_owner_hid(self, running: Hub) -> None:
        await running.supervisor.set_guests(LIB, False)
        with pytest.raises(PermissionDenied):
            await browse(running, GUEST)

    async def test_a_revoked_token_logs_in_again(self, running: Hub, server: FakeJellyfin) -> None:
        server.token = "revoked"
        # The top level asks two things at once: both get a 401, one logs in again.
        assert (await browse(running)).items
        assert server.logins == 2


class TestSearch:
    @pytest.mark.parametrize(
        ("kinds", "types"),
        [
            (None, "Movie,Series,Episode,BoxSet"),
            (["episode", "movie"], "Movie,Episode"),
            (["collection", "track"], "BoxSet"),
        ],
    )
    async def test_search_asks_for_the_kinds_and_reads_the_total(
        self, running: Hub, server: FakeJellyfin, kinds: list[JsonValue] | None, types: str
    ) -> None:
        page = await search(running, query="Film 1", kinds=kinds)

        assert (len(page.items), page.total, page.next) == (11, 11, None)
        query = server.items_asked()[-1]
        assert (query["searchTerm"], query["IncludeItemTypes"]) == ("Film 1", types)

    async def test_a_search_for_kinds_it_never_has_asks_nothing(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        before = len(server.requests)
        page = await search(running, query="Film", kinds=["track", "album"])

        assert (page.items, page.total, page.next) == ((), 0, None)
        assert len(server.requests) == before


class TestHome:
    async def test_the_home_has_continue_watching_next_up_and_the_latest_per_library(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.views.append({"Id": "e" * 32, "Name": "Music", "CollectionType": "music"})
        sections = await home(running, GUEST)

        assert [(s.id, s.title, s.node) for s in sections] == [
            ("resume", "Continue watching", f"{LIB}:resume"),
            ("nextup", "Next up", f"{LIB}:nextup"),
            (f"latest:{MOVIES}", "Recently added in Movies", f"{LIB}:view:{MOVIES}"),
        ]
        resume, next_up, latest = sections
        assert (resume.items[0].title, resume.items[0].resume) == ("The 400 Blows", 600)
        assert resume.items[0].backdrop == f"{FILM}/Backdrop/bd1"
        assert next_up.items[0].subtitle == "S1 E3 · Twin Peaks"
        # Shows had nothing new: no shelf. Each item shows once.
        assert [i.title for i in latest.items] == ["Film 1", "Film 2"]
        asked = [r.url.params for r in server.requests if r.url.path == "/Items/Latest"]
        assert sorted(q["parentId"] for q in asked) == sorted([MOVIES, SHOWS])

    async def test_recently_added_shows_a_film_the_library_holds_twice_once(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        nile = {"Name": "Death on the Nile", "Type": "Movie", "ProductionYear": 2022}
        server.latest = [
            nile | {"Id": "d1" * 16, "ProviderIds": {"Tmdb": "505026"}},
            # Jellyfin sends a provider it has no id from as null.
            nile | {"Id": "d2" * 16, "ProviderIds": {"Imdb": None, "Tmdb": "505026"}},
            # The same title in another year is another film.
            nile | {"Id": "d3" * 16, "ProductionYear": 1978},
            nile | {"Id": "d4" * 16, "ProductionYear": 1978},
            # With no id and no year, nothing says two films of one title are one.
            {"Id": "d5" * 16, "Name": "Home", "Type": "Movie"},
            {"Id": "d6" * 16, "Name": "Home", "Type": "Movie"},
        ]
        latest = (await home(running))[-1]

        assert [(i.title, i.subtitle) for i in latest.items] == [
            ("Film 1", "1959"),
            ("Film 2", "1959"),
            ("Death on the Nile", "2022"),
            ("Death on the Nile", "1978"),
            ("Home", None),
            ("Home", None),
        ]

    async def test_a_film_jellyfin_named_after_its_file_takes_its_folder_s_title(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        folder = "/media/Movies/Harry Potter and the Deathly Hallows Part 1 (2010) [1080p]"
        server.latest = [
            {"Id": "e1" * 16, "Name": "hp7", "Type": "Movie", "Path": f"{folder}/hp7.mkv"},
            # A name of its own, or a folder with no year, is kept.
            {
                "Id": "e2" * 16,
                "Name": "Ran",
                "Type": "Movie",
                "Path": "/media/Movies/Ran (1985)/ran-1080p.mkv",
            },
            {"Id": "e3" * 16, "Name": "home", "Type": "Movie", "Path": "/media/Movies/home.mkv"},
            # Only a film is named after its folder: a home video keeps its own name.
            {
                "Id": "e4" * 16,
                "Name": "IMG_1234",
                "Type": "Video",
                "Path": "/media/Videos/Greece (2019)/IMG_1234.mp4",
            },
        ]
        latest = (await home(running))[-1]

        assert [(i.title, i.subtitle) for i in latest.items[2:]] == [
            ("Harry Potter and the Deathly Hallows Part 1", "2010"),
            ("Ran", None),
            ("home", None),
            ("IMG_1234", None),
        ]

    async def test_a_shelf_with_nothing_on_it_is_left_out(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.resume = []
        assert "resume" not in [s.id for s in await home(running)]


class TestDetail:
    async def test_a_film_has_its_facts_people_and_backdrop(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        film = await detail(running, f"{LIB}:item:{FILM}", GUEST)

        assert (film.item.title, film.item.kind, film.item.resume) == (
            "The 400 Blows",
            "movie",
            600,
        )
        assert (film.item.backdrop, film.item.duration) == (f"{FILM}/Backdrop/bd1", 5940)
        assert (film.overview, film.year, film.genres) == (
            "A boy in Paris.",
            1959,
            ("Drama", "Crime"),
        )
        assert (film.rating, film.age_rating) == (7.5, "PG")
        assert [(p.name, p.role, p.image) for p in film.people] == [
            ("Jean-Pierre Léaud", "Antoine", f"{ACTOR}/Primary/c0"),
            ("François Truffaut", "Director", None),
        ]
        assert film.sections == ()
        assert [(p.id, p.kind, p.title) for p in film.parents] == [
            (f"{LIB}:view:{MOVIES}", "folder", "Movies")
        ]
        image = await library(running).image(f"{ACTOR}/Primary/c0", None)
        assert image.data.startswith(f"jpeg {ACTOR} c0".encode())

    async def test_a_series_has_next_up_then_each_season_with_its_episodes(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        series = await detail(running, f"{LIB}:item:{SERIES}")

        assert (series.item.kind, series.overview, series.year) == (
            "series",
            "A town with secrets.",
            1990,
        )
        assert series.item.backdrop == f"{SERIES}/Backdrop/5e"
        assert [(s.id, s.title, s.node) for s in series.sections] == [
            ("nextup", "Next up", None),
            (f"season:{SEASON}", "Season 1", f"{LIB}:item:{SEASON}"),
            (f"season:{SEASON2}", "Season 2", f"{LIB}:item:{SEASON2}"),
        ]
        next_up, first, second = series.sections
        assert next_up.items[0].id == f"{LIB}:item:{EPISODE}"
        assert [(e.title, e.played, e.resume) for e in (*first.items, *second.items)] == [
            ("Pilot", True, None),
            ("Laura's Secret Diary", False, 300),
        ]
        asked = next(r.url.params for r in server.requests if r.url.path == "/Shows/NextUp")
        assert (asked["seriesId"], asked["limit"]) == (SERIES, "1")

    async def test_an_episode_names_its_library_series_and_season(self, running: Hub) -> None:
        episode = await detail(running, f"{LIB}:item:{EPISODE}")
        assert [(p.id, p.kind, p.title) for p in episode.parents] == [
            (f"{LIB}:view:{SHOWS}", "folder", "Shows"),
            (f"{LIB}:item:{SERIES}", "series", "Twin Peaks"),
            (f"{LIB}:item:{SEASON}", "season", "Season 1"),
        ]

    async def test_a_season_has_its_episodes(self, running: Hub) -> None:
        season = await detail(running, f"{LIB}:item:{SEASON}")
        assert [(s.id, [i.title for i in s.items]) for s in season.sections] == [
            (f"season:{SEASON}", ["Pilot"])
        ]

    async def test_a_collection_has_its_contents(self, running: Hub) -> None:
        boxset = await detail(running, f"{LIB}:item:{BOXSET}")
        assert (boxset.item.kind, boxset.item.subtitle) == ("collection", "2")
        (contents,) = boxset.sections
        assert (contents.id, contents.title, contents.node) == (
            "contents",
            "Antoine Doinel",
            f"{LIB}:item:{BOXSET}",
        )
        assert [i.title for i in contents.items] == ["Film 1", "Film 2"]

    @pytest.mark.parametrize("item", [f"{LIB}:view:{MOVIES}", f"{LIB}:resume", f"x.y:item:{FILM}"])
    async def test_only_an_item_of_the_library_has_a_detail(self, running: Hub, item: str) -> None:
        with pytest.raises(InvalidArguments):
            await detail(running, item)

    async def test_an_item_the_server_does_not_have_is_not_found(self, running: Hub) -> None:
        with pytest.raises(NotFound):
            await detail(running, f"{LIB}:item:{'d' * 32}")


class TestPlayed:
    async def set_played(self, hub: Hub, item: str, played: bool, caller: Caller = OWNER) -> None:
        await call(hub, "jellyfin.library.set_played", caller, item=item, played=played)

    async def test_a_film_is_marked_played_then_unplayed(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        item = f"{LIB}:item:{FILM}"
        await self.set_played(running, item, True, GUEST)
        film = (await detail(running, item)).item
        assert (film.played, film.resume) == (True, None)

        await self.set_played(running, item, False)
        film = (await detail(running, item)).item
        assert (film.played, film.resume) == (False, None)
        marks = [
            (r.method, r.url.params["userId"]) for r in server.requests if "Played" in r.url.path
        ]
        assert marks == [("POST", USER), ("DELETE", USER)]

    async def test_a_whole_series_can_be_marked(self, running: Hub, server: FakeJellyfin) -> None:
        await self.set_played(running, f"{LIB}:item:{SERIES}", True)
        assert server.played == {SERIES: True}

    async def test_a_shelf_or_another_sources_item_is_refused(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        for item in (f"{LIB}:resume", f"x.y:item:{FILM}"):
            with pytest.raises(InvalidArguments):
                await self.set_played(running, item, True)
        assert server.played == {}


class TestImages:
    # The media plugin rounds the width and caches the image (its own tests).
    async def test_artwork_is_fetched_at_the_width_asked(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        image = await library(running).image(f"{FILM}/Primary/abc123", 320)

        assert (image.data, image.content_type) == (
            f"jpeg {FILM} abc123 320".encode(),
            "image/jpeg",
        )
        (fetched,) = [r for r in server.requests if "/Images/" in r.url.path]
        assert fetched.url.params["quality"] == "85"

    async def test_a_backdrop_is_served(self, running: Hub) -> None:
        image = await library(running).image(f"{FILM}/Backdrop/bd1", 1280)
        assert image.data.startswith(f"jpeg {FILM} bd1".encode())

    @pytest.mark.parametrize("ref", ["../System/Info", f"{FILM}/Logo/abc", f"{FILM}/Primary/x y"])
    async def test_a_ref_that_is_not_an_image_ref_is_not_found(
        self, running: Hub, server: FakeJellyfin, ref: str
    ) -> None:
        with pytest.raises(NotFound):
            await library(running).image(ref, None)
        assert not [r for r in server.requests if "/Images/" in r.url.path]


class TestStream:
    async def test_a_file_the_player_decodes_plays_directly_through_the_hub(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        stream = await stream_of(running, StreamRequest(item=f"{LIB}:item:{FILM}", profile=PROFILE))

        assert stream.url == (
            f"Videos/{FILM}/stream?static=true&MediaSourceId=ms1&PlaySessionId=ps1"
        )
        assert (stream.mime, stream.transcoded, stream.start) == ("video/x-matroska", False, 600)
        assert stream.session == "ps1|ms1|DirectPlay"
        assert stream.item is not None and stream.item.title == "The 400 Blows"
        assert [(t.id, t.label, t.language) for t in stream.audio_tracks] == [
            ("1", "English AAC", "eng")
        ]
        assert (stream.audio_track, stream.subtitle) == ("1", "2")
        assert stream.subtitles[0].url == f"Videos/{FILM}/Subtitles/2/0/Stream.vtt"
        body = server.playback_bodies[0]
        assert (body["StartTimeTicks"], body["DeviceProfile"]["Name"]) == (6_000_000_000, "webOS")
        # The chosen subtitle is asked for now, so Jellyfin has extracted it when the TV asks.
        await eventually(lambda: any(r.url.path.endswith("Stream.vtt") for r in server.requests))
        warm = next(r for r in server.requests if r.url.path.endswith("Stream.vtt"))
        assert warm.extensions["timeout"]["read"] == WARM_TIMEOUT

    async def test_a_start_and_tracks_given_by_the_player_are_passed_on(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        request = StreamRequest(
            item=f"{LIB}:item:{FILM}", profile=PROFILE, start=0, audio_track="1", subtitle="off"
        )

        stream = await stream_of(running, request)

        body = server.playback_bodies[0]
        assert (body["StartTimeTicks"], body["AudioStreamIndex"]) == (0, 1)
        assert body["SubtitleStreamIndex"] == -1
        assert (stream.start, stream.subtitle) == (0, None)

    async def test_a_picture_subtitle_is_burned_into_a_transcode(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.playback = playback(direct=False, picture=True)

        stream = await stream_of(running, StreamRequest(item=f"{LIB}:item:{FILM}", profile=PROFILE))

        assert server.playback_bodies[1]["SubtitleStreamIndex"] == 2
        assert stream.url == f"videos/{FILM}/master.m3u8?MediaSourceId=ms1"
        assert (stream.mime, stream.transcoded) == ("application/vnd.apple.mpegurl", True)
        assert stream.session == "ps1|ms1|Transcode"
        assert stream.subtitles[0].url is None

    async def test_a_series_is_not_played(self, running: Hub) -> None:
        request = StreamRequest(item=f"{LIB}:item:{SERIES}", profile=PROFILE)
        with pytest.raises(InvalidArguments, match="only browsed"):
            await stream_of(running, request)

    async def test_the_library_has_no_stream_of_its_own(self, running: Hub) -> None:
        with pytest.raises(InvalidArguments, match="pick an item"):
            await stream_of(running, StreamRequest(profile=PROFILE))


class TestRelay:
    async def test_a_byte_range_is_fetched_with_the_session_not_a_key(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        relayed = await library(running).relay(
            f"Videos/{FILM}/stream", "static=true&ApiKey=old", {"range": "bytes=2-5"}
        )
        body = b"".join([chunk async for chunk in relayed.body])
        await relayed.close()

        assert (relayed.status, body) == (206, bytes([2, 3, 4, 5]))
        assert relayed.headers == {
            "content-type": "video/x-matroska",
            "content-range": "bytes 2-5/100",
            "accept-ranges": "bytes",
            "content-length": "4",
        }
        asked = server.requests[-1]
        assert (asked.url.path, str(asked.url.params)) == (f"/Videos/{FILM}/stream", "static=true")
        assert f'Token="{server.token}"' in asked.headers["authorization"]

    async def test_a_playlist_names_its_parts_without_the_key(self, running: Hub) -> None:
        texts: list[str] = []
        for path in (f"videos/{FILM}/master.m3u8", f"videos/{FILM}/main.m3u8"):
            relayed = await library(running).relay(path, "MediaSourceId=ms1", {})
            texts.append(b"".join([c async for c in relayed.body]).decode())
            assert relayed.headers["content-length"] == str(len(texts[-1]))
            await relayed.close()

        assert "main.m3u8?a=1\n" in texts[0]
        assert 'URI="subs.m3u8",NAME="en"' in texts[0]
        assert "hls1/main/0.mp4?b=2\n" in texts[1]
        assert not any("api_key" in t.lower() for t in texts)

    @pytest.mark.parametrize(
        "path",
        [
            "Users/me",
            "System/Info",
            "videos",
            f"Videos/{FILM}/../../Users/me",
            f"Videos//{FILM}",
            # Decoded once by the hub, again by Jellyfin.
            "videos/%2e%2e/%2e%2e/Users/me",
            f"videos/{FILM}%2F..%2F..%2FUsers",
            "videos\\..\\Users",
        ],
    )
    async def test_only_a_video_path_is_relayed(
        self, running: Hub, server: FakeJellyfin, path: str
    ) -> None:
        asked = len(server.requests)
        with pytest.raises(NotFound):
            await library(running).relay(path, "", {})
        assert len(server.requests) == asked

    async def test_a_revoked_session_logs_in_again(
        self, running: Hub, server: FakeJellyfin
    ) -> None:
        server.token = "revoked elsewhere"

        relayed = await library(running).relay(f"Videos/{FILM}/stream", "", {"range": "bytes=0-1"})
        await relayed.close()

        assert relayed.status == 206
        assert server.logins == 2

    async def test_a_stored_stream_url_is_ignored(self, hub: Hub) -> None:
        await hub.supervisor.add("jellyfin", SETTINGS | {"stream_url": "http://10.0.0.5:8096"})

        assert (await settled(hub)).status == "running"


class TestProgress:
    async def report(
        self,
        hub: Hub,
        position: float,
        state: PlayState,
        session: str | None = "ps1|ms1|DirectPlay",
    ) -> None:
        await library(hub).progress(f"{LIB}:item:{FILM}", position, state, session)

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
        with pytest.raises(InvalidArguments):
            await library(running).progress(f"other.lib:item:{FILM}", 1, "playing", None)


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"


# The library page's entry in `ui/vite.config.ts`.
LIBRARY_PAGE: dict[str, JsonValue] = {
    "id": "library",
    "title": "Jellyfin",
    "icon": "film-strip",
    "guests": True,
}


async def test_the_library_page_reaches_a_guest_with_the_library(
    tmp_path: Path, server: FakeJellyfin
) -> None:
    ui = build_ui(tmp_path / "jellyfin-ui", pages=[LIBRARY_PAGE])
    async with serve(
        tmp_path,
        [NOTES, PLUGIN],
        locate_ui=at(ui, "jellyfin"),
        transport=httpx.MockTransport(server),
    ) as live:
        await live.hub.supervisor.add("jellyfin", SETTINGS)
        await started(live.hub, "jellyfin")
        ws, sync, _ = await synced(live, "guest")
        async with ws:
            (jellyfin,) = [c for c in sync["connections"] if c["id"] == "jellyfin"]
            assert jellyfin["ui"]["pages"] == [LIBRARY_PAGE]
            assert LIB in [e["id"] for e in sync["entities"]]
