from typing import assert_type

import pytest
from pydantic import ValidationError
from shelter_core import (
    Caller,
    Connection,
    InvalidArguments,
    NotFound,
    OperationSpec,
    Percent,
    Plugin,
    PluginContractError,
    Settings,
    State,
)
from shelter_media import (
    Command,
    Cursor,
    Image,
    ItemId,
    Library,
    LibraryFeatures,
    LibraryState,
    MediaDetail,
    MediaItem,
    MediaKind,
    MediaPage,
    MediaPerson,
    MediaSection,
    MediaSort,
    Playable,
    Player,
    PlayerFeatures,
    PlayerProfile,
    PlayerState,
    PlayState,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    StreamSource,
    Track,
    TrackKind,
    UrlStream,
    item_id,
    offset_cursor,
    playable_source,
    split_item_id,
)
from shelter_media.audio import AudioOutput, AudioOutputState
from shelter_media.tv import Tv, TvState


class SpotifyPlayer(Player[PlayerState], package="spotify", type_name="player"):
    """A typed implementation: pyright checks each method against the interface."""

    async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None: ...

    async def control(self, command: Command) -> None: ...

    async def seek(self, position: float) -> None: ...

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None: ...

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None: ...


class SpotifyLibrary(Library[LibraryState], package="spotify", type_name="library"):
    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=self.local_id, items=())

    async def search(
        self,
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage:
        return MediaPage(source=self.local_id, items=())

    async def stream(self, request: StreamRequest) -> Stream:
        raise InvalidArguments(f"{self.name} plays on its own players only")


class JellyfinLibrary(Library[LibraryState], package="jellyfin", type_name="library"):
    """A library with detail and home that streams, has artwork and takes progress."""

    def __init__(self) -> None:
        super().__init__("library", name="Jellyfin")
        self.progress_reports: list[tuple[str, float, PlayState]] = []

    async def detail(self, item: ItemId) -> MediaDetail:
        return MediaDetail(item=SERIES, sections=(SEASONS,))

    async def home(self) -> tuple[MediaSection, ...]:
        return (SEASONS,)

    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=self.local_id, items=())

    async def search(
        self,
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: tuple[MediaKind, ...] | None = None,
    ) -> MediaPage:
        return MediaPage(source=self.local_id, items=())

    async def stream(self, request: StreamRequest) -> Stream:
        return UrlStream(url=f"Videos/{request.item}/stream")

    async def image(self, ref: str, width: int | None) -> Image:
        return Image(b"\x89PNG", "image/png")

    async def progress(
        self, item: ItemId, position: float, state: PlayState, session: str | None
    ) -> None:
        self.progress_reports.append((item, position, state))


class Spotify(Connection[Settings]):
    async def start(self) -> None: ...


class Jellyfin(Connection[Settings]):
    async def start(self) -> None: ...


SERIES = MediaItem(
    id="jellyfin.library:s1",
    source="jellyfin.library",
    kind="series",
    title="The Wire",
    backdrop="s1/Backdrop/0",
    playable=False,
    browsable=True,
)
SEASONS = MediaSection(
    id="seasons",
    title="Seasons",
    items=(SERIES.model_copy(update={"id": "jellyfin.library:s1x1", "kind": "season"}),),
)
MOVIE = MediaItem(
    id="jellyfin.library:m1",
    source="jellyfin.library",
    kind="movie",
    title="Heat",
    subtitle="1995",
)
BROWSER = PlayerProfile(
    name="browser", containers=("mp4",), video_codecs=("h264",), audio_codecs=("aac",)
)


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    plugin = Plugin("spotify", "Spotify", Spotify, types=[SpotifyPlayer, SpotifyLibrary])
    return dict(plugin.operations)


class TestOperations:
    def test_ids(self, ops: dict[str, OperationSpec]) -> None:
        assert sorted(ops) == [
            "media.library.browse",
            "media.library.detail",
            "media.library.home",
            "media.library.search",
            "media.player.control",
            "media.player.play",
            "media.player.repeat",
            "media.player.seek",
            "media.player.select_track",
            "media.player.shuffle",
            "media.player.volume",
        ]

    def test_metadata(self, ops: dict[str, OperationSpec]) -> None:
        assert all(op.meta.guests for op in ops.values())
        # Home is for the pages; browse gives the agent the same shelves.
        assert {op_id for op_id, op in ops.items() if not op.meta.agent} == {"media.library.home"}
        timeouts = {op_id: op.meta.timeout for op_id, op in ops.items() if op.meta.timeout != 10}
        assert timeouts == {
            "media.player.play": 90,
            "media.library.browse": 20,
            "media.library.search": 20,
            "media.library.detail": 20,
            "media.library.home": 20,
        }
        queries = {op_id for op_id, op in ops.items() if op.meta.kind == "query"}
        assert queries == {
            "media.library.browse",
            "media.library.search",
            "media.library.detail",
            "media.library.home",
        }

    def test_targets(self, ops: dict[str, OperationSpec]) -> None:
        assert {op.target for op_id, op in ops.items() if op_id.startswith("media.library")} == {
            Library
        }
        assert {op.target for op_id, op in ops.items() if op_id.startswith("media.player")} == {
            Player
        }

    def test_argument_bounds(self, ops: dict[str, OperationSpec]) -> None:
        refused: list[tuple[str, dict[str, object]]] = [
            ("media.player.play", {"item": "x" * 501}),
            ("media.player.seek", {"position": -1}),
            ("media.player.volume", {"level": 101}),
            ("media.player.control", {"command": "rewind"}),
            ("media.player.select_track", {"kind": "video"}),
            ("media.library.search", {"query": ""}),
            ("media.library.browse", {"cursor": "x" * 501}),
            ("media.library.browse", {"node": "x" * 501}),
            ("media.library.browse", {"sort": "name"}),
            ("media.library.browse", {"unwatched": "maybe"}),
            ("media.library.browse", {"reverse": "maybe"}),
            ("media.library.search", {"query": "x", "kinds": ["song"]}),
            ("media.library.search", {"query": "x", "kinds": ["movie"] * 21}),
            ("media.library.detail", {"item": "x" * 501}),
            ("media.library.detail", {}),
            ("media.library.search", {"query": "x" * 201}),
            ("media.player.select_track", {"kind": "audio", "track": "x" * 101}),
            ("media.player.shuffle", {}),
            ("media.player.repeat", {"mode": "all"}),
        ]
        for op_id, bad in refused:
            with pytest.raises(ValidationError):
                ops[op_id].args.model_validate(bad)

    def test_browse_sorts_and_filters_only_when_asked(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.library.browse"].args
        plain = args.model_validate({}).model_dump()
        assert (plain["sort"], plain["unwatched"], plain["reverse"]) == (None, False, False)
        for sort in ("title", "added", "released", "rating"):
            asked = args.model_validate({"sort": sort, "unwatched": True, "reverse": True})
            assert asked.model_dump() == {
                "node": None,
                "cursor": None,
                "sort": sort,
                "unwatched": True,
                "reverse": True,
            }

    def test_search_takes_kinds_or_every_kind(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.library.search"].args
        assert args.model_validate({"query": "heat"}).model_dump()["kinds"] is None
        asked = args.model_validate({"query": "heat", "kinds": ["movie", "track"]})
        assert asked.model_dump()["kinds"] == ("movie", "track")
        none = args.model_validate({"query": "heat", "kinds": []})
        assert none.model_dump()["kinds"] == ()

    def test_play_takes_an_item_or_a_stream_source(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.player.play"].args
        for playable in ("jellyfin.library:m1", "webcam.desk"):
            assert args.model_validate({"item": playable}).model_dump() == {
                "item": playable,
                "resume": True,
            }
        assert ops["media.player.play"].caller == "caller"

    def test_a_page_knows_its_total_or_not(self) -> None:
        assert MediaPage(source="s.x", items=()).total is None
        assert MediaPage(source="s.x", items=(), total=1432).total == 1432
        with pytest.raises(ValidationError):
            MediaPage(source="s.x", items=(), total=-1)

    def test_track_none_turns_subtitles_off(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.player.select_track"].args.model_validate({"kind": "subtitle"})
        assert args.model_dump() == {"kind": "subtitle", "track": None}


class TestLibraryMethods:
    async def test_defaults_refuse_or_do_nothing(self) -> None:
        library = SpotifyLibrary("library", name="Spotify")
        with pytest.raises(NotFound, match="Spotify has no images"):
            await library.image("cover", None)
        with pytest.raises(NotFound, match="Spotify relays no streams"):
            await library.relay("Videos/1/stream", "", {})
        await library.progress("spotify.library:1", 3.0, "playing", None)

    async def test_a_library_that_streams_answers(self) -> None:
        library = JellyfinLibrary()
        request = StreamRequest(item=MOVIE.id, profile=BROWSER)
        assert await library.stream(request) == UrlStream(url=f"Videos/{MOVIE.id}/stream")
        assert await library.image("m1/Primary/0", 300) == Image(b"\x89PNG", "image/png")
        await library.progress(MOVIE.id, 12.5, "paused", None)
        assert library.progress_reports == [(MOVIE.id, 12.5, "paused")]

    def test_are_not_operations(self) -> None:
        plugin = Plugin("jellyfin", "Jellyfin", Jellyfin, types=[JellyfinLibrary])
        assert set(plugin.operations) == {
            "media.library.browse",
            "media.library.detail",
            "media.library.home",
            "media.library.search",
        }

    def test_a_library_streams_only_when_its_state_says_so(self) -> None:
        assert not LibraryState().features.streams
        assert LibraryState(
            server="jf.home", features=LibraryFeatures(streams=True)
        ).features.streams


class TestShuffleAndRepeat:
    async def test_a_player_without_them_refuses(self) -> None:
        player = SpotifyPlayer("pc", name="PC")
        with pytest.raises(InvalidArguments, match="PC has no shuffle"):
            await player.shuffle(True)
        with pytest.raises(InvalidArguments, match="PC has no repeat"):
            await player.repeat("track")

    def test_args(self, ops: dict[str, OperationSpec]) -> None:
        assert ops["media.player.shuffle"].args.model_validate({"on": True}).model_dump() == {
            "on": True
        }
        mode = {"mode": "context"}
        assert ops["media.player.repeat"].args.model_validate(mode).model_dump() == mode


class TestDetailAndHome:
    async def test_a_library_without_them_refuses(self) -> None:
        library = SpotifyLibrary("library", name="Spotify")
        with pytest.raises(InvalidArguments, match="has no detail"):
            await library.detail("spotify.library:1")
        with pytest.raises(InvalidArguments, match="has no home"):
            await library.home()

    async def test_a_library_with_them_answers(self) -> None:
        library = JellyfinLibrary()
        detail = await library.detail(SERIES.id)
        assert detail.item.backdrop == "s1/Backdrop/0"
        assert detail.sections[0].items[0].kind == "season"
        assert await library.home() == (SEASONS,)

    def test_detail_defaults(self) -> None:
        detail = MediaDetail(item=SERIES)
        assert detail.model_dump(exclude={"item"}) == {
            "overview": None,
            "year": None,
            "genres": (),
            "rating": None,
            "age_rating": None,
            "people": (),
            "sections": (),
            "parents": (),
        }

    def test_people_and_sections(self) -> None:
        director = MediaPerson(name="Michael Mann", role="Director", image="p1/Primary/0")
        more = MediaSection(id="latest", title="Latest", items=(), node="jellyfin.library:v1")
        detail = MediaDetail(item=SERIES, people=(director,), sections=(more,), rating=8.3)
        assert detail.people[0].role == "Director"
        assert detail.sections[0].node == "jellyfin.library:v1"
        with pytest.raises(ValidationError):
            MediaDetail(item=SERIES, rating=11)


class TestItemIds:
    def test_round_trip(self) -> None:
        assert item_id("spotify.library", "spotify:track:1") == "spotify.library:spotify:track:1"
        assert split_item_id("spotify.library:spotify:track:1") == (
            "spotify.library",
            "spotify:track:1",
        )

    @pytest.mark.parametrize("bad", ["", "nocolon", ":abc", "src:"])
    def test_bad_id(self, bad: str) -> None:
        with pytest.raises(InvalidArguments):
            split_item_id(bad)

    def test_the_source_of_a_playable(self) -> None:
        assert playable_source("spotify.library:spotify:track:1") == "spotify.library"
        assert playable_source("webcam.desk") == "webcam.desk"
        with pytest.raises(InvalidArguments):
            playable_source(":abc")

    def test_offset_cursor(self) -> None:
        assert (offset_cursor(None), offset_cursor("40")) == (0, 40)
        with pytest.raises(InvalidArguments):
            offset_cursor("-1")


class TestPlayer:
    def test_position_advances_while_playing(self) -> None:
        playing = PlayerState(
            state="playing", item=MOVIE, position=10, position_at=100, duration=60
        )
        assert playing.position_now(105) == 15
        assert playing.position_now(500) == 60
        paused = playing.model_copy(update={"state": "paused"})
        assert paused.position_now(105) == 10
        assert PlayerState(state="idle").position_now(105) is None

    def test_title_follows_the_item(self) -> None:
        playing = PlayerState(state="playing", item=MOVIE, title="stale")
        assert playing.title == MOVIE.title
        dumped = playing.model_dump()
        assert PlayerState.model_validate(dumped).title == MOVIE.title
        assert PlayerState.model_validate(dumped | {"item": None}).title is None
        other = MOVIE.model_copy(update={"title": "Ronin"})
        assert PlayerState.model_validate(dumped | {"item": other}).title == "Ronin"
        assert PlayerState(state="idle").title is None

    def test_a_stream_source_keeps_its_title_while_it_shows(self) -> None:
        live = PlayerState(state="playing", stream_source="webcam.desk", title="Desk")
        assert (live.item, live.title) == (None, "Desk")
        dumped = live.model_dump()
        assert PlayerState.model_validate(dumped).title == "Desk"
        assert PlayerState.model_validate(dumped | {"stream_source": None}).title is None
        assert PlayerState.model_validate(dumped | {"item": MOVIE}).title == MOVIE.title

    def test_the_title_follows_a_merge(self) -> None:
        player = SpotifyPlayer("pc", name="PC")
        player.state = PlayerState(state="playing", item=MOVIE)
        player.update(item=MOVIE.model_copy(update={"title": "Ronin"}))
        assert player.state.title == "Ronin"

    def test_shuffle_and_repeat_are_unknown_by_default(self) -> None:
        idle = PlayerState(state="idle")
        assert (idle.shuffle, idle.repeat) == (None, None)
        assert PlayerState(state="playing", shuffle=True, repeat="context").repeat == "context"
        with pytest.raises(ValidationError):
            PlayerState(state="playing", repeat="always")  # pyright: ignore[reportArgumentType]

    def test_what_a_player_can_do_is_its_state(self) -> None:
        idle = PlayerState(state="idle")
        assert (idle.volume, idle.muted) == (None, None)
        assert idle.features == PlayerFeatures()
        assert not any(idle.features.model_dump().values())
        soloist = PlayerState(
            state="idle", features=PlayerFeatures(seek=True, skip=True, spectrum=True)
        )
        assert soloist.model_dump()["features"] == {
            "seek": True,
            "skip": True,
            "stop": False,
            "streams": False,
            "spectrum": True,
        }

    def test_item_backdrop_and_saved_are_unknown_by_default(self) -> None:
        assert (MOVIE.backdrop, MOVIE.saved) == (None, None)
        assert MOVIE.model_copy(update={"saved": True}).saved

    def test_types(self) -> None:
        assert SpotifyPlayer.types == ("spotify.player", "media.player")
        assert SpotifyLibrary.types == (
            "spotify.library",
            "media.library",
            "media.stream_source",
        )
        assert SpotifyPlayer.state_model is PlayerState
        assert SpotifyLibrary.state_model is LibraryState


class NoPlay(Player[PlayerState], package="box"):
    async def control(self, command: Command) -> None: ...

    async def seek(self, position: float) -> None: ...

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None: ...

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None: ...


class Box(Connection[Settings]):
    async def start(self) -> None: ...


class TestUnfinishedPlayer:
    def test_cannot_be_made(self) -> None:
        with pytest.raises(TypeError, match="play"):
            NoPlay("tv", name="TV")  # pyright: ignore[reportAbstractUsage]

    def test_is_refused_by_its_plugin(self) -> None:
        with pytest.raises(PluginContractError, match="NoPlay does not implement play"):
            Plugin("box", "Box", Box, types=[NoPlay])


def _named[E](cls: type[E]) -> type[E]:
    return cls


def test_an_interface_named_alone_has_its_own_state_model() -> None:
    # So `hub.get(Library, …)` is a `Library[LibraryState]`, not a `Library[Unknown]`.
    assert_type(_named(StreamSource), type[StreamSource[State]])
    assert_type(_named(Library), type[Library[LibraryState]])
    assert_type(_named(Player), type[Player[PlayerState]])
    assert_type(_named(Tv), type[Tv[TvState]])
    assert_type(_named(AudioOutput), type[AudioOutput[AudioOutputState]])
