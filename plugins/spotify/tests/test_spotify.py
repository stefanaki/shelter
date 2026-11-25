"""The spotify plugin in a real hub, against a double of Spotify's accounts service, Web API
and image server."""

import base64
import hashlib
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any, cast
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from hub_http import http_client, hub_app
from pydantic import JsonValue
from shelter.discovery import installed
from shelter.uis import find_ui
from shelter_core import (
    Caller,
    InvalidArguments,
    NotFound,
    OpenUrl,
    OperationFailed,
    PermissionDenied,
)
from shelter_media import (
    LibraryFeatures,
    LibraryState,
    MediaDetail,
    MediaItem,
    MediaPage,
    MediaSection,
    PlayerProfile,
    StreamRequest,
)
from shelter_spotify import PLUGIN
from shelter_spotify.connection import Spotify
from shelter_spotify.entities import SpotifyLibrary
from shelter_spotify.webapi import SCOPES
from supervision import GUEST, OWNER, SupervisedHub, supervising, until

PUBLIC_URL = "https://hub.example"
CALLBACK = f"{PUBLIC_URL}/c/spotify/oauth"
CLIENT_ID = "c" * 32
LIB = "spotify.library"
ME = "giorgos"
COVER = "ab67616d0000b273" + "1" * 24
SMALL = "ab67616d00004851" + "2" * 24

PROFILE = PlayerProfile(
    name="browser", containers=("mp4",), video_codecs=("h264",), audio_codecs=("aac",)
)

type Json = dict[str, Any]


def uri(kind: str, n: int) -> str:
    return f"spotify:{kind}:{kind[:2]}{n:020d}"


def images() -> list[Json]:
    return [
        {"url": f"https://i.scdn.co/image/{SMALL}", "width": 64},
        {"url": f"https://i.scdn.co/image/{COVER}", "width": 300},
    ]


NINA = uri("artist", 1)


def album(n: int) -> Json:
    return {
        "uri": uri("album", n),
        "name": f"Album {n}",
        "images": images(),
        "artists": [{"name": "Nina Simone", "uri": NINA}],
        "release_date": "1965-06",
        "genres": [],
    }


def track(n: int, *, with_album: bool = True, by: str = NINA) -> Json:
    body: Json = {
        "uri": uri("track", n),
        "name": f"Track {n}",
        "duration_ms": 200_000,
        "artists": [{"name": "Nina Simone", "uri": by}, {"name": "Duke"}],
    }
    if with_album:
        body["album"] = album(1)
    return body


def playlist(n: int, owner: str = ME, collaborative: bool = False) -> Json:
    return {
        "uri": uri("playlist", n),
        "name": f"Playlist {n}",
        "images": None,
        "owner": {"id": owner, "display_name": owner.title()},
        "collaborative": collaborative,
    }


def paged(items: list[Any], request: httpx.Request) -> Json:
    q = request.url.params
    start, limit = int(q.get("offset", 0)), int(q.get("limit", 20))
    more = start + limit < len(items)
    page = items[start : start + limit]
    return {"items": page, "next": "https://next" if more else None, "total": len(items)}


class FakeSpotify:
    """The accounts service, the Web API and the image server: one account, every request
    kept. A code is good once, for the PKCE challenge it was handed out with."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.challenges: dict[str, str] = {}
        self.refresh_tokens = {"saved"}
        self.access = ""
        self.issued = 0
        self.expires_in = 3600
        self.rotate = False
        self.playlists = [playlist(n) for n in range(60)] + [playlist(60, owner="someone")]
        self.answers: dict[str, httpx.Response] = {}
        self.down = False
        self.token_answer: httpx.Response | None = None
        self.scope = " ".join(SCOPES)
        self.saved = {uri("track", 0), uri("album", 1)}

    def authorize(self, url: str) -> dict[str, str]:
        """The owner logs in: the callback's query."""
        query = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
        assert query["code_challenge_method"] == "S256"
        assert query["redirect_uri"] == CALLBACK
        code = f"code{len(self.challenges)}"
        self.challenges[code] = query["code_challenge"]
        return {"code": code, "state": query["state"]}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("no route", request=request)
        host, path = request.url.host, request.url.path
        if host == "accounts.spotify.com" and path == "/api/token" and self.token_answer:
            return self.token_answer
        if host == "accounts.spotify.com" and path == "/api/token":
            return self._token({k: v[0] for k, v in parse_qs(request.content.decode()).items()})
        if host == "i.scdn.co":
            ref = path.rsplit("/", 1)[-1]
            if ref != COVER:
                return httpx.Response(404)
            return httpx.Response(200, content=b"jpeg", headers={"content-type": "image/jpeg"})
        assert host == "api.spotify.com"
        if request.headers.get("authorization") != f"Bearer {self.access}":
            return httpx.Response(401, json={"error": {"status": 401, "message": "expired"}})
        if path in self.answers:
            return self.answers[path]
        if path == "/v1/me/library" and request.method in ("PUT", "DELETE"):
            uris = set(request.url.params["uris"].split(","))
            self.saved = self.saved | uris if request.method == "PUT" else self.saved - uris
            return httpx.Response(200)
        assert request.method == "GET"
        return httpx.Response(200, json=self._api(path.removeprefix("/v1"), request))

    def _token(self, form: dict[str, str]) -> httpx.Response:
        assert form["client_id"] == CLIENT_ID
        if form["grant_type"] == "authorization_code":
            challenge = self.challenges.pop(form["code"], None)
            digest = hashlib.sha256(form["code_verifier"].encode()).digest()
            if challenge != base64.urlsafe_b64encode(digest).rstrip(b"=").decode():
                return httpx.Response(400, json={"error": "invalid_grant"})
            assert form["redirect_uri"] == CALLBACK
            refresh: str | None = f"login{len(self.refresh_tokens)}"
        elif form["refresh_token"] in self.refresh_tokens:
            refresh = f"rotated{self.issued}" if self.rotate else None
        else:
            return httpx.Response(
                400, json={"error": "invalid_grant", "error_description": "Refresh token revoked"}
            )
        if refresh:
            self.refresh_tokens.add(refresh)
        self.issued += 1
        self.access = f"access{self.issued}"
        body: Json = {
            "access_token": self.access,
            "expires_in": self.expires_in,
            "scope": self.scope,
        }
        return httpx.Response(200, json=body | ({"refresh_token": refresh} if refresh else {}))

    def _api(self, path: str, request: httpx.Request) -> Json | list[bool]:
        if path == "/me/library/contains":
            uris = request.url.params["uris"].split(",")
            assert len(uris) <= 40
            return [u in self.saved for u in uris]
        if path == "/me":
            return {"id": ME, "display_name": "Giorgos"}
        if path == "/me/playlists":
            return paged(self.playlists, request)
        if path == "/me/albums":
            return paged([{"album": album(n)} for n in range(3)], request)
        if path == "/me/tracks":
            return paged([{"track": track(n)} for n in range(2)], request)
        if path == "/me/player/recently-played":
            return {"items": [{"track": track(1)}, {"track": track(2)}, {"track": track(1)}]}
        if path.startswith("/playlists/") and not path.endswith("/items"):
            n = int(path.removeprefix("/playlists/pl"))
            owner = "someone" if n == 60 else ME
            description = 'Songs by <a href="spotify:artist:x">Nina</a> &amp; friends'
            return playlist(n, owner=owner) | {"description": description}
        if path.startswith("/playlists/"):
            entries: list[Json | None] = [
                {"item": track(1)},
                {"track": track(2)},
                {"item": {"uri": "spotify:episode:ep00000000000001", "name": "An episode"}},
                {"item": {"uri": "spotify:local:a:b:c:1", "name": "A local file"}},
                None,
            ]
            return paged(entries, request)
        if path.startswith("/albums/") and path.endswith("/tracks"):
            return paged([track(n, with_album=False) for n in range(3)], request)
        if path.startswith("/albums/"):
            tracks = [track(n, with_album=False) for n in range(3)]
            return album(1) | {"genres": ["jazz"], "tracks": {"items": tracks, "next": None}}
        if path.startswith("/artists/") and path.endswith("/albums"):
            return paged([album(n) for n in range(2)], request)
        if path.startswith("/artists/"):
            return {"uri": NINA, "name": "Nina Simone", "images": images(), "genres": ["soul"]}
        if path.startswith("/tracks/"):
            return track(1)
        if path == "/search" and request.url.params["type"] == "track":
            return {"tracks": {"items": [track(3), track(4, by=uri("artist", 2))], "next": None}}
        if path == "/search":
            found: dict[str, Json] = {
                "artists": {
                    "items": [{"uri": uri("artist", 1), "name": "Nina Simone"}],
                    "next": None,
                    "total": 1,
                },
                "albums": {"items": [album(1)], "next": None, "total": 1},
                "playlists": {
                    "items": [playlist(1, owner="someone"), None],
                    "next": None,
                    "total": 2,
                },
                "tracks": {"items": [track(1)], "next": "https://next", "total": 37},
            }
            asked = request.url.params["type"].split(",")
            return {block: found[block] for block in found if block.removesuffix("s") in asked}
        raise AssertionError(f"unexpected {path}")

    def api_paths(self) -> list[str]:
        return [r.url.path for r in self.requests if r.url.host == "api.spotify.com"]

    def token_grants(self) -> list[str]:
        forms = [parse_qs(r.content.decode()) for r in self.requests if r.url.path == "/api/token"]
        return [f["grant_type"][0] for f in forms]


@pytest.fixture
def spotify() -> FakeSpotify:
    return FakeSpotify()


@pytest.fixture
async def hub(tmp_path: Path, spotify: FakeSpotify) -> AsyncIterator[SupervisedHub]:
    transport = httpx.MockTransport(spotify)
    async with supervising(tmp_path, [PLUGIN], public_url=PUBLIC_URL, transport=transport) as hub:
        yield hub


async def add(hub: SupervisedHub, **settings: JsonValue) -> SupervisedHub:
    # Other Connect devices are polled; test_web_players.py covers them.
    values: dict[str, JsonValue] = {"client_id": CLIENT_ID, "other_devices": False}
    await hub.supervisor.add("spotify", values | settings)
    await hub.until_status("spotify", "running")
    return hub


@pytest.fixture
async def running(hub: SupervisedHub) -> SupervisedHub:
    """Connected to an account: its refresh token is stored, and the start has asked whose."""
    await add(hub, refresh_token="saved")
    await eventually(lambda: library(hub) == LibraryState(server="Giorgos"))
    return hub


def instance(hub: SupervisedHub) -> Spotify:
    return hub.running("spotify", Spotify)


async def health(hub: SupervisedHub) -> str | None:
    return await instance(hub).health()


async def browse(hub: SupervisedHub, caller: Caller = OWNER, **args: JsonValue) -> MediaPage:
    page = await hub.call(LIB, "media.library.browse", args, caller)
    assert isinstance(page, MediaPage)
    return page


async def search(hub: SupervisedHub, caller: Caller = OWNER, **args: JsonValue) -> MediaPage:
    page = await hub.call(LIB, "media.library.search", args, caller)
    assert isinstance(page, MediaPage)
    return page


async def home(hub: SupervisedHub, caller: Caller = OWNER) -> tuple[MediaSection, ...]:
    shelves = await hub.call(LIB, "media.library.home", {}, caller)
    assert isinstance(shelves, tuple)
    return cast(tuple[MediaSection, ...], shelves)


async def detail(hub: SupervisedHub, native: str, caller: Caller = OWNER) -> MediaDetail:
    found = await hub.call(LIB, "media.library.detail", {"item": f"{LIB}:{native}"}, caller)
    assert isinstance(found, MediaDetail)
    return found


async def save(hub: SupervisedHub, native: str, saved: bool, caller: Caller = OWNER) -> None:
    args: dict[str, JsonValue] = {"item": f"{LIB}:{native}", "saved": saved}
    await hub.call(LIB, "spotify.library.save", args, caller)


def ids(items: tuple[MediaItem, ...]) -> list[str]:
    return [i.id.removeprefix(f"{LIB}:") for i in items]


async def eventually(check: Callable[[], bool]) -> None:
    async def checked() -> bool:
        return check()

    await until(checked)


def library(hub: SupervisedHub) -> LibraryState | None:
    state = hub.registry.state(LIB)
    assert state is not None
    assert isinstance(state.value, LibraryState)
    return state.value


def library_entity(hub: SupervisedHub) -> SpotifyLibrary:
    entity = instance(hub).entities["library"]
    assert isinstance(entity, SpotifyLibrary)
    return entity


async def login_url(hub: SupervisedHub) -> str:
    opened = await hub.call("spotify", "spotify.connect")
    assert isinstance(opened, OpenUrl)
    return opened.url


async def redirect(hub: SupervisedHub, params: dict[str, str]) -> httpx.Response:
    """The provider sends the owner's browser back to the hub."""
    async with http_client(hub_app(hub, public_url=PUBLIC_URL)) as http:
        return await http.get("/c/spotify/oauth", params=params)


async def login(hub: SupervisedHub, spotify: FakeSpotify) -> None:
    done = await redirect(hub, spotify.authorize(await login_url(hub)))
    assert (done.status_code, done.headers.get("location")) == (303, "/#/settings"), done.text


async def stored_token(hub: SupervisedHub) -> JsonValue:
    return (await hub.supervisor.get("spotify")).settings.get("refresh_token")


class TestAccount:
    async def test_it_runs_without_an_account_and_says_so_in_health(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await add(hub)

        assert await health(hub) == ("no Spotify account connected: connect it in Settings")
        assert library(hub) == LibraryState(features=LibraryFeatures(streams=False))
        info = hub.registry.info(LIB)
        assert info is not None
        assert (info.name, info.guests, info.types) == (
            "Spotify",
            True,
            ("spotify.library", "media.library", "media.stream_source"),
        )
        with pytest.raises(OperationFailed, match="no Spotify account"):
            await browse(hub, node=f"{LIB}:folder:playlists")
        assert spotify.requests == []

    async def test_the_login_url_asks_for_the_account_with_pkce(self, hub: SupervisedHub) -> None:
        await add(hub)
        url = urlsplit(await login_url(hub))
        query = {k: v[0] for k, v in parse_qs(url.query).items()}

        assert (url.scheme, url.netloc, url.path) == ("https", "accounts.spotify.com", "/authorize")
        assert (query["client_id"], query["response_type"]) == (CLIENT_ID, "code")
        assert (query["redirect_uri"], query["code_challenge_method"]) == (CALLBACK, "S256")
        assert "playlist-read-private" in query["scope"].split()
        assert query["state"]

    async def test_a_login_round_trip_stores_the_account(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await add(hub)

        await login(hub, spotify)

        assert await stored_token(hub) == "login1"
        assert await health(hub) is None
        assert library(hub) == LibraryState(server="Giorgos")
        assert (await browse(hub, node=f"{LIB}:folder:albums")).items

    async def test_an_odd_token_answer_is_refused_without_quoting_it(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await add(hub)
        back = spotify.authorize(await login_url(hub))
        odd = {"access_token": {"value": "s3cret-access"}, "refresh_token": "s3cret-refresh"}
        spotify.token_answer = httpx.Response(200, json=odd)

        refused = await redirect(hub, back)

        assert refused.status_code == 502
        assert "sent an unexpected answer" in refused.text
        assert "s3cret" not in refused.text
        assert await stored_token(hub) is None

    async def test_the_saved_account_is_used_from_the_start(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        assert await health(running) is None
        assert spotify.api_paths() == ["/v1/me"]

    async def test_a_login_the_person_refused_is_an_error(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await add(hub)
        state = spotify.authorize(await login_url(hub))["state"]

        refused = await redirect(hub, {"error": "access_denied", "state": state})

        assert refused.status_code == 400
        assert "access_denied" in refused.text
        assert await stored_token(hub) is None

    async def test_a_code_with_the_wrong_verifier_is_refused(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await add(hub)
        back = spotify.authorize(await login_url(hub))
        spotify.challenges[back["code"]] = "another"

        refused = await redirect(hub, back)

        assert refused.status_code == 400
        assert "Spotify refused the login" in refused.text
        assert await stored_token(hub) is None

    async def test_a_rotated_refresh_token_is_kept_for_later_starts(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.rotate = True
        spotify.access = "expired"

        await browse(running, node=f"{LIB}:folder:albums")

        rotated = await stored_token(running)
        assert isinstance(rotated, str)
        assert rotated.startswith("rotated")
        spotify.refresh_tokens = {rotated}
        spotify.rotate = False
        await running.supervisor.set_enabled("spotify", False)
        await running.supervisor.set_enabled("spotify", True)
        await running.until_status("spotify", "running")
        assert (await browse(running, node=f"{LIB}:folder:albums")).items

    async def test_a_revoked_login_shows_in_health_and_stops_asking(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.refresh_tokens = set()
        spotify.access = "revoked"

        with pytest.raises(OperationFailed, match="refused the saved login"):
            await browse(running, node=f"{LIB}:folder:albums")
        with pytest.raises(OperationFailed, match="refused the saved login"):
            await browse(running, node=f"{LIB}:folder:albums")

        assert spotify.token_grants() == ["refresh_token", "refresh_token"]
        problem = await health(running)
        assert problem is not None
        assert "Refresh token revoked" in problem

        await login(running, spotify)
        assert await health(running) is None
        assert (await browse(running, node=f"{LIB}:folder:albums")).items

    async def test_an_access_token_is_refreshed_when_it_expires(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.expires_in = 60  # within the margin: stale at once
        await add(hub, refresh_token="saved")
        await eventually(lambda: spotify.issued == 1)

        await browse(hub, node=f"{LIB}:folder:albums")
        await browse(hub, node=f"{LIB}:folder:albums")

        assert spotify.token_grants() == ["refresh_token"] * 3

    async def test_a_token_the_api_refuses_is_refreshed_once(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await browse(running, node=f"{LIB}:folder:albums")
        grants = len(spotify.token_grants())
        spotify.access = "revoked by Spotify"

        assert (await browse(running, node=f"{LIB}:folder:albums")).items
        assert len(spotify.token_grants()) == grants + 1

    async def test_after_a_rate_limit_it_waits_without_asking(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.answers["/v1/me/albums"] = httpx.Response(429, headers={"Retry-After": "30"})
        with pytest.raises(OperationFailed, match="slow down; try again in 30 s"):
            await browse(running, node=f"{LIB}:folder:albums")
        asked = len(spotify.api_paths())

        with pytest.raises(OperationFailed, match="slow down"):
            await browse(running, node=f"{LIB}:folder:liked")
        assert len(spotify.api_paths()) == asked

    async def test_an_unreachable_spotify_is_an_operation_failure(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.down = True
        with pytest.raises(OperationFailed, match="cannot be reached: no route"):
            await browse(running, node=f"{LIB}:folder:albums")


class TestBrowse:
    async def test_the_top_level_is_the_folders(self, running: SupervisedHub) -> None:
        page = await browse(running)

        assert (page.source, page.node, page.title) == (LIB, None, "Spotify")
        assert [(i.id, i.title) for i in page.items] == [
            (f"{LIB}:folder:playlists", "Your playlists"),
            (f"{LIB}:folder:liked", "Liked songs"),
            (f"{LIB}:folder:albums", "Saved albums"),
            (f"{LIB}:folder:recent", "Recently played"),
        ]
        assert all(i.browsable and not i.playable and i.kind == "folder" for i in page.items)

    async def test_playlists_come_in_pages_and_only_own_ones_open(
        self, running: SupervisedHub
    ) -> None:
        node = f"{LIB}:folder:playlists"
        page = await browse(running, node=node)

        assert (page.title, len(page.items), page.next) == ("Your playlists", 50, "50")
        first = page.items[0]
        assert (first.id, first.kind, first.subtitle) == (
            f"{LIB}:{uri('playlist', 0)}",
            "playlist",
            "Giorgos",
        )
        assert first.playable and first.browsable

        rest = await browse(running, node=node, cursor="50")
        assert (len(rest.items), rest.next) == (11, None)
        followed = rest.items[-1]
        assert followed.playable and not followed.browsable

    async def test_a_playlist_lists_its_tracks_to_play_in_it(self, running: SupervisedHub) -> None:
        context = uri("playlist", 3)
        page = await browse(running, node=f"{LIB}:{context}")

        assert [i.id for i in page.items] == [
            f"{LIB}:{context}|{uri('track', 1)}",
            f"{LIB}:{context}|{uri('track', 2)}",
        ]
        item = page.items[0]
        assert (item.kind, item.title, item.subtitle, item.duration) == (
            "track",
            "Track 1",
            "Nina Simone, Duke",
            200,
        )
        assert item.image == COVER
        assert item.playable and not item.browsable

    async def test_an_album_lists_its_tracks_with_its_cover(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        context = uri("album", 1)
        page = await browse(running, node=f"{LIB}:{context}")

        assert page.title == "Album 1"
        assert page.items[0].id == f"{LIB}:{context}|{uri('track', 0)}"
        assert {i.image for i in page.items} == {COVER}
        assert {i.subtitle for i in page.items} == {"Nina Simone, Duke"}
        tracks = next(r for r in spotify.requests if r.url.path.endswith("/tracks"))
        assert (tracks.url.params["limit"], tracks.url.params["offset"]) == ("50", "0")

    async def test_an_artist_lists_albums_and_singles(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        page = await browse(running, node=f"{LIB}:{uri('artist', 1)}")

        assert [(i.title, i.kind, i.subtitle) for i in page.items] == [
            ("Album 0", "album", "Nina Simone"),
            ("Album 1", "album", "Nina Simone"),
        ]
        assert spotify.requests[-1].url.params["include_groups"] == "album,single"

    async def test_liked_songs_play_in_the_liked_songs_context(
        self, running: SupervisedHub
    ) -> None:
        page = await browse(running, node=f"{LIB}:folder:liked")

        liked = f"spotify:user:{ME}:collection"
        assert [i.id for i in page.items] == [
            f"{LIB}:{liked}|{uri('track', 0)}",
            f"{LIB}:{liked}|{uri('track', 1)}",
        ]

    async def test_saved_albums_open(self, running: SupervisedHub) -> None:
        page = await browse(running, node=f"{LIB}:folder:albums")
        first = page.items[0]
        assert (first.id, first.browsable) == (f"{LIB}:{uri('album', 0)}", True)

    async def test_recently_played_lists_each_track_once(self, running: SupervisedHub) -> None:
        page = await browse(running, node=f"{LIB}:folder:recent")
        assert ([i.title for i in page.items], page.next, page.total) == (
            ["Track 1", "Track 2"],
            None,
            None,
        )

    @pytest.mark.parametrize(("folder", "total"), [("playlists", 61), ("albums", 3), ("liked", 2)])
    async def test_a_folder_knows_its_total(
        self, running: SupervisedHub, folder: str, total: int
    ) -> None:
        first = await browse(running, node=f"{LIB}:folder:{folder}")
        assert first.total == total

    @pytest.mark.parametrize(
        "native",
        [uri("track", 1), "spotify:show:sh00000000000000000001", "nothing", "a|b"],
    )
    async def test_what_cannot_be_browsed_is_refused(
        self, running: SupervisedHub, native: str
    ) -> None:
        with pytest.raises(InvalidArguments, match="can't be browsed"):
            await browse(running, node=f"{LIB}:{native}")

    async def test_a_node_of_another_source_is_refused(self, running: SupervisedHub) -> None:
        with pytest.raises(InvalidArguments, match="is not from"):
            await browse(running, node=f"other.library:{uri('album', 1)}")

    @pytest.mark.parametrize("node", [None, f"{LIB}:folder:albums", f"{LIB}:{uri('album', 1)}"])
    @pytest.mark.parametrize("asked", [{"sort": "added"}, {"reverse": True}, {"unwatched": True}])
    async def test_nothing_is_sorted_or_filtered(
        self, running: SupervisedHub, node: str | None, asked: dict[str, JsonValue]
    ) -> None:
        where: dict[str, JsonValue] = {"node": node} if node else {}
        with pytest.raises(InvalidArguments, match="can't be sorted or filtered"):
            await running.call(LIB, "media.library.browse", {**where, **asked})

    async def test_an_unknown_folder_is_not_found(self, running: SupervisedHub) -> None:
        with pytest.raises(NotFound, match="no folder"):
            await browse(running, node=f"{LIB}:folder:podcasts")

    async def test_spotify_errors_keep_their_reason(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        refusal = {"error": {"status": 403, "message": "Forbidden", "reason": "DEVELOPMENT_MODE"}}
        spotify.answers["/v1/me/albums"] = httpx.Response(403, json=refusal)
        spotify.answers["/v1/me/tracks"] = httpx.Response(404, json={"error": {"message": "gone"}})
        spotify.answers["/v1/me/playlists"] = httpx.Response(502)

        with pytest.raises(InvalidArguments, match=r"Forbidden \(DEVELOPMENT_MODE\)"):
            await browse(running, node=f"{LIB}:folder:albums")
        with pytest.raises(NotFound, match="gone"):
            await browse(running, node=f"{LIB}:folder:liked")
        with pytest.raises(OperationFailed, match="502"):
            await browse(running, node=f"{LIB}:folder:playlists")

    async def test_a_guest_browses_and_searches(self, running: SupervisedHub) -> None:
        assert (await browse(running, GUEST, node=f"{LIB}:folder:albums")).items
        assert (await search(running, GUEST, query="nina")).items

    async def test_a_guest_does_not_browse_a_library_the_owner_hid(
        self, running: SupervisedHub
    ) -> None:
        await running.supervisor.set_guests(LIB, False)
        with pytest.raises(PermissionDenied):
            await browse(running, GUEST)


class TestSearch:
    async def test_search_finds_artists_albums_playlists_and_tracks(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        page = await search(running, query="nina")

        assert (page.title, page.next, page.total) == ("nina", "10", None)
        assert [(i.kind, i.title) for i in page.items] == [
            ("artist", "Nina Simone"),
            ("album", "Album 1"),
            ("playlist", "Playlist 1"),
            ("track", "Track 1"),
        ]
        artist, _, followed, found = page.items
        assert artist.browsable and artist.playable
        assert not followed.browsable
        assert found.id == f"{LIB}:{uri('track', 1)}"
        q = spotify.requests[-1].url.params
        assert (q["q"], q["type"], q["limit"], q["offset"]) == (
            "nina",
            "artist,album,playlist,track",
            "10",
            "0",
        )

    async def test_one_kind_is_searched_alone_with_its_total(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        page = await search(running, query="nina", kinds=["album"])

        assert ([(i.kind, i.title) for i in page.items], page.total) == ([("album", "Album 1")], 1)
        assert spotify.requests[-1].url.params["type"] == "album"

    async def test_several_kinds_have_no_one_total(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        page = await search(running, query="nina", kinds=["track", "artist", "movie"])

        assert ([i.kind for i in page.items], page.total) == (["artist", "track"], None)
        assert spotify.requests[-1].url.params["type"] == "artist,track"

    async def test_a_search_for_kinds_it_never_has_asks_nothing(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        before = len(spotify.requests)
        page = await search(running, query="nina", kinds=["movie", "episode"])

        assert (page.items, page.total, page.next) == ((), 0, None)
        assert len(spotify.requests) == before

    async def test_the_next_page_starts_where_the_last_ended(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        await search(running, query="nina", cursor="10")
        assert spotify.requests[-1].url.params["offset"] == "10"


class TestHome:
    async def test_the_shelves_are_the_folders_first_items(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        shelves = await home(running, GUEST)

        assert [(s.id, s.title, s.node) for s in shelves] == [
            ("recent", "Recently played", f"{LIB}:folder:recent"),
            ("playlists", "Your playlists", f"{LIB}:folder:playlists"),
            ("albums", "Saved albums", f"{LIB}:folder:albums"),
            ("liked", "Liked songs", f"{LIB}:folder:liked"),
        ]
        recent, playlists, albums, liked = shelves
        assert ids(recent.items) == [uri("track", 1), uri("track", 2)]
        assert len(playlists.items) == 20
        assert [i.title for i in albums.items] == ["Album 0", "Album 1", "Album 2"]
        liked_context = f"spotify:user:{ME}:collection"
        assert ids(liked.items) == [f"{liked_context}|{uri('track', n)}" for n in range(2)]
        assert {i.saved for i in albums.items + liked.items} == {True}
        assert {i.saved for i in recent.items + playlists.items} == {None}
        asked = {r.url.path: r.url.params.get("limit") for r in spotify.requests}
        assert asked["/v1/me/playlists"] == asked["/v1/me/albums"] == "20"

    async def test_a_shelf_spotify_refuses_fails_the_home_with_its_reason(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        refusal = {"error": {"status": 403, "message": "Forbidden", "reason": "DEVELOPMENT_MODE"}}
        spotify.answers["/v1/me/albums"] = httpx.Response(403, json=refusal)

        with pytest.raises(InvalidArguments, match=r"Forbidden \(DEVELOPMENT_MODE\)"):
            await home(running)

    async def test_an_empty_folder_has_no_shelf(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.playlists = []
        assert [s.id for s in await home(running)] == ["recent", "albums", "liked"]

    async def test_saved_albums_and_liked_songs_show_as_saved_when_browsed(
        self, running: SupervisedHub
    ) -> None:
        for folder in ("albums", "liked"):
            page = await browse(running, node=f"{LIB}:folder:{folder}")
            assert {i.saved for i in page.items} == {True}


class TestDetail:
    async def test_an_album_has_its_tracks_artists_and_facts(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        album_uri = uri("album", 1)
        found = await detail(running, album_uri, GUEST)

        assert (found.item.id, found.item.kind, found.item.saved) == (
            f"{LIB}:{album_uri}",
            "album",
            True,
        )
        assert (found.year, found.genres) == (1965, ("jazz",))
        tracks, artists = found.sections
        assert (tracks.id, tracks.title, tracks.node) == ("tracks", "Tracks", f"{LIB}:{album_uri}")
        assert ids(tracks.items) == [f"{album_uri}|{uri('track', n)}" for n in range(3)]
        assert [i.saved for i in tracks.items] == [True, False, False]
        assert {i.image for i in tracks.items} == {COVER}
        assert (artists.id, ids(artists.items)) == ("artists", [NINA])
        assert artists.items[0].browsable
        assert ids(found.parents) == [NINA]
        contains = [r for r in spotify.requests if r.url.path == "/v1/me/library/contains"]
        assert len(contains) == 1  # the album's tracks come with it

    async def test_an_own_playlist_has_its_description_and_tracks(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        playlist_uri = uri("playlist", 3)
        found = await detail(running, playlist_uri)

        assert found.overview == "Songs by Nina & friends"
        assert found.item.browsable
        (tracks,) = found.sections
        assert ids(tracks.items) == [f"{playlist_uri}|{uri('track', n)}" for n in (1, 2)]
        assert [i.saved for i in tracks.items] == [False, False]
        asked = next(
            r for r in spotify.requests if r.url.path.endswith("/playlists/pl" + "0" * 19 + "3")
        )
        assert "owner(id,display_name)" in asked.url.params["fields"]

    async def test_a_followed_playlist_has_no_tracks_to_list(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        found = await detail(running, uri("playlist", 60))

        assert (found.item.browsable, found.sections) == (False, ())
        assert not [r for r in spotify.requests if r.url.path.endswith("/items")]

    async def test_an_artist_has_popular_tracks_and_albums(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        found = await detail(running, NINA)

        assert (found.item.title, found.item.kind, found.genres) == (
            "Nina Simone",
            "artist",
            ("soul",),
        )
        popular, albums = found.sections
        assert (popular.id, popular.title, ids(popular.items)) == (
            "top",
            "Popular",
            [uri("track", 3)],
        )
        assert (albums.id, albums.node) == ("albums", f"{LIB}:{NINA}")
        assert [(i.title, i.saved) for i in albums.items] == [
            ("Album 0", False),
            ("Album 1", True),
        ]
        searched = next(r for r in spotify.requests if r.url.path == "/v1/search")
        assert searched.url.params["q"] == 'artist:"Nina Simone"'

    async def test_a_track_in_a_playlist_keeps_its_id_and_has_its_album(
        self, running: SupervisedHub
    ) -> None:
        native = f"{uri('playlist', 3)}|{uri('track', 1)}"
        found = await detail(running, native)

        assert (ids((found.item,)), found.item.saved, found.year) == ([native], False, 1965)
        album, artists = found.sections
        assert (album.id, ids(album.items), album.items[0].saved) == (
            "album",
            [uri("album", 1)],
            True,
        )
        assert ids(artists.items) == [NINA]
        assert ids(found.parents) == [NINA, uri("album", 1)]

    @pytest.mark.parametrize("native", ["folder:liked", "spotify:show:sh00000000000000000001"])
    async def test_what_has_no_detail_is_refused(self, running: SupervisedHub, native: str) -> None:
        with pytest.raises(InvalidArguments, match="has no detail"):
            await detail(running, native)

    async def test_an_item_of_another_source_is_refused(self, running: SupervisedHub) -> None:
        with pytest.raises(InvalidArguments, match="is not from"):
            await running.call(LIB, "media.library.detail", {"item": f"other.library:{NINA}"})


class TestSave:
    async def test_a_track_and_an_album_are_saved_and_removed(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        playlist_uri = uri("playlist", 3)
        track_uri = uri("track", 1)

        await save(running, f"{playlist_uri}|{track_uri}", True, GUEST)
        await save(running, uri("album", 1), False)

        assert spotify.saved == {uri("track", 0), track_uri}
        found = await detail(running, playlist_uri)
        assert [i.saved for i in found.sections[0].items] == [True, False]
        writes = [
            (r.method, r.url.params["uris"])
            for r in spotify.requests
            if r.method != "GET" and r.url.host == "api.spotify.com"
        ]
        assert writes == [("PUT", track_uri), ("DELETE", uri("album", 1))]

    @pytest.mark.parametrize("native", [uri("playlist", 3), NINA, "folder:liked"])
    async def test_only_tracks_and_albums_are_saved(
        self, running: SupervisedHub, native: str
    ) -> None:
        with pytest.raises(InvalidArguments, match="only Spotify tracks and albums"):
            await save(running, native, True)

    async def test_a_login_from_before_saving_asks_to_connect_again(
        self, hub: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        spotify.scope = " ".join(s for s in SCOPES if s != "user-library-modify")
        await add(hub, refresh_token="saved")
        await eventually(lambda: library(hub) == LibraryState(server="Giorgos"))

        assert await health(hub) == (
            "connect the Spotify account again to allow user-library-modify"
        )
        with pytest.raises(InvalidArguments, match="connect it again"):
            await save(hub, uri("track", 1), True)
        assert not [r for r in spotify.requests if r.method == "PUT"]

        spotify.scope = " ".join(SCOPES)  # a new login grants what the plugin asks for
        await login(hub, spotify)
        assert await health(hub) is None
        await save(hub, uri("track", 1), True)


class TestImages:
    # The media plugin's route serves and caches them (§7.2).
    async def test_artwork_comes_from_spotify_s_image_server(
        self, running: SupervisedHub, spotify: FakeSpotify
    ) -> None:
        image = await library_entity(running).image(COVER, 300)

        assert (image.data, image.content_type) == (b"jpeg", "image/jpeg")
        assert [r.url.path for r in spotify.requests if r.url.host == "i.scdn.co"] == [
            f"/image/{COVER}"
        ]

    async def test_a_missing_image_is_not_found(self, running: SupervisedHub) -> None:
        with pytest.raises(NotFound):
            await library_entity(running).image(SMALL, None)

    @pytest.mark.parametrize("ref", ["../v1/me", "ABC", "1" * 100])
    async def test_a_ref_that_is_not_an_image_id_is_not_asked_for(
        self, running: SupervisedHub, spotify: FakeSpotify, ref: str
    ) -> None:
        with pytest.raises(NotFound):
            await library_entity(running).image(ref, None)
        assert not [r for r in spotify.requests if r.url.host == "i.scdn.co"]


class TestStream:
    async def test_items_play_only_on_spotify_players(self, running: SupervisedHub) -> None:
        with pytest.raises(InvalidArguments, match="only on Spotify players"):
            await library_entity(running).stream(
                StreamRequest(item=f"{LIB}:{uri('track', 1)}", profile=PROFILE)
            )


def test_the_hub_finds_the_plugin_and_its_ui() -> None:
    assert PLUGIN in installed()
    assert find_ui(PLUGIN) == Path(__file__).resolve().parents[1] / "ui"
