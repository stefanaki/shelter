import pytest
from pydantic import ValidationError
from shelter_core import (
    Connection,
    InvalidArguments,
    NotFound,
    Percent,
    Plugin,
    Ref,
    Settings,
)
from shelter_core.entities import Entity
from shelter_core.media import (
    Command,
    Image,
    ItemId,
    MediaDetail,
    MediaItem,
    MediaKind,
    MediaPage,
    MediaPerson,
    MediaPlayer,
    MediaSection,
    MediaSort,
    MediaSource,
    Player,
    PlayerProfile,
    PlayState,
    Source,
    Stream,
    StreamRequest,
    Track,
    TrackKind,
    item_id,
    offset_cursor,
    split_item_id,
)
from shelter_core.operations import OperationSpec


class Spotify(Connection[Settings], Player, Source):
    """A typed implementation of both media contracts."""

    async def start(self) -> None: ...

    async def play(self, player: Ref[MediaPlayer], item: ItemId, resume: bool = True) -> None: ...

    async def control(self, player: Ref[MediaPlayer], command: Command) -> None: ...

    async def seek(self, player: Ref[MediaPlayer], position: float) -> None: ...

    async def volume(
        self, player: Ref[MediaPlayer], level: Percent | None = None, muted: bool | None = None
    ) -> None: ...

    async def select_track(
        self, player: Ref[MediaPlayer], kind: TrackKind, track: Track | None = None
    ) -> None: ...

    async def browse(
        self,
        source: Ref[MediaSource],
        node: ItemId | None = None,
        cursor: str | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self,
        source: Ref[MediaSource],
        query: str,
        cursor: str | None = None,
        kinds: tuple[MediaKind, ...] | None = None,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())


class Jellyfin(Connection[Settings], Source):
    """A source with detail and home that streams, has artwork and takes progress reports."""

    async def start(self) -> None: ...

    async def detail(self, source: Ref[MediaSource], item: ItemId) -> MediaDetail:
        return MediaDetail(item=SERIES, sections=(SEASONS,))

    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]:
        return (SEASONS,)

    async def browse(
        self,
        source: Ref[MediaSource],
        node: ItemId | None = None,
        cursor: str | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self,
        source: Ref[MediaSource],
        query: str,
        cursor: str | None = None,
        kinds: tuple[MediaKind, ...] | None = None,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream:
        return Stream(url=f"https://jf/{request.item}")

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        return Image(b"\x89PNG", "image/png")

    async def progress(
        self,
        source: Ref[MediaSource],
        item: ItemId,
        position: float,
        state: PlayState,
        session: str | None,
    ) -> None: ...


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


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    return dict(Plugin("spotify", "Spotify", Spotify).operations)


BROWSER = PlayerProfile(
    name="browser", containers=("mp4",), video_codecs=("h264",), audio_codecs=("aac",)
)
LIBRARY = Ref[MediaSource](Entity.create("spotify", "spotify", "library", MediaSource, "Library"))


class TestOperations:
    def test_ids(self, ops: dict[str, OperationSpec]) -> None:
        assert sorted(ops) == [
            "media.browse",
            "media.control",
            "media.detail",
            "media.home",
            "media.play",
            "media.repeat",
            "media.search",
            "media.seek",
            "media.select_track",
            "media.shuffle",
            "media.volume",
        ]

    def test_metadata(self, ops: dict[str, OperationSpec]) -> None:
        assert all(op.meta.guests for op in ops.values())
        # Home is for the pages; browse gives the agent the same shelves.
        assert {op_id for op_id, op in ops.items() if not op.meta.agent} == {"media.home"}
        timeouts = {op_id: op.meta.timeout for op_id, op in ops.items() if op.meta.timeout != 10}
        assert timeouts == {
            "media.play": 90,
            "media.browse": 20,
            "media.search": 20,
            "media.detail": 20,
            "media.home": 20,
        }
        kinds = {op_id: op.meta.kind for op_id, op in ops.items() if op.meta.kind == "query"}
        assert set(kinds) == {"media.browse", "media.search", "media.detail", "media.home"}

    def test_targets(self, ops: dict[str, OperationSpec]) -> None:
        targets = {op_id: (op.entity_param, op.entity_type) for op_id, op in ops.items()}
        assert targets["media.browse"] == ("source", MediaSource)
        assert targets["media.detail"] == ("source", MediaSource)
        assert targets["media.home"] == ("source", MediaSource)
        assert targets["media.play"] == ("player", MediaPlayer)

    def test_argument_bounds(self, ops: dict[str, OperationSpec]) -> None:
        refused: list[tuple[str, dict[str, object]]] = [
            ("media.play", {"item": "x" * 501}),
            ("media.seek", {"position": -1}),
            ("media.volume", {"level": 101}),
            ("media.control", {"command": "rewind"}),
            ("media.select_track", {"kind": "video"}),
            ("media.search", {"query": ""}),
            ("media.browse", {"cursor": "x" * 501}),
            ("media.browse", {"node": "x" * 501}),
            ("media.browse", {"sort": "name"}),
            ("media.browse", {"unwatched": "maybe"}),
            ("media.browse", {"reverse": "maybe"}),
            ("media.search", {"query": "x", "kinds": ["song"]}),
            ("media.search", {"query": "x", "kinds": ["movie"] * 21}),
            ("media.detail", {"item": "x" * 501}),
            ("media.detail", {}),
            ("media.search", {"query": "x" * 201}),
            ("media.select_track", {"kind": "audio", "track": "x" * 101}),
            ("media.shuffle", {}),
            ("media.repeat", {"mode": "all"}),
        ]
        for op_id, bad in refused:
            target = ops[op_id].entity_param
            with pytest.raises(ValidationError):
                ops[op_id].args.model_validate({target: "spotify.x", **bad})

    def test_browse_sorts_and_filters_only_when_asked(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.browse"].args
        plain = args.model_validate({"source": "jellyfin.library"}).model_dump()
        assert (plain["sort"], plain["unwatched"], plain["reverse"]) == (None, False, False)
        for sort in ("title", "added", "released", "rating"):
            asked = args.model_validate(
                {"source": "s.x", "sort": sort, "unwatched": True, "reverse": True}
            )
            assert asked.model_dump() == {
                "source": "s.x",
                "node": None,
                "cursor": None,
                "sort": sort,
                "unwatched": True,
                "reverse": True,
            }

    def test_search_takes_kinds_or_every_kind(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.search"].args
        plain = args.model_validate({"source": "s.x", "query": "heat"}).model_dump()
        assert plain["kinds"] is None
        asked = args.model_validate({"source": "s.x", "query": "heat", "kinds": ["movie", "track"]})
        assert asked.model_dump()["kinds"] == ("movie", "track")
        none = args.model_validate({"source": "s.x", "query": "heat", "kinds": []})
        assert none.model_dump()["kinds"] == ()

    def test_a_page_knows_its_total_or_not(self) -> None:
        assert MediaPage(source="s.x", items=()).total is None
        assert MediaPage(source="s.x", items=(), total=1432).total == 1432
        with pytest.raises(ValidationError):
            MediaPage(source="s.x", items=(), total=-1)

    def test_track_none_turns_subtitles_off(self, ops: dict[str, OperationSpec]) -> None:
        args = ops["media.select_track"].args.model_validate(
            {"player": "spotify.pc", "kind": "subtitle"}
        )
        assert args.model_dump() == {"player": "spotify.pc", "kind": "subtitle", "track": None}


class TestHubOnlyMethods:
    async def test_defaults_refuse(self) -> None:
        # The defaults use no connection member, so no scope is needed.
        source = Spotify.__new__(Spotify)
        with pytest.raises(InvalidArguments):
            await source.stream(LIBRARY, StreamRequest(item="spotify.library:1", profile=BROWSER))
        with pytest.raises(NotFound):
            await source.image(LIBRARY, "cover", None)
        await source.progress(LIBRARY, "spotify.library:1", 3.0, "playing", None)

    def test_are_not_operations(self) -> None:
        assert set(Plugin("jellyfin", "Jellyfin", Jellyfin).operations) == {
            "media.browse",
            "media.detail",
            "media.home",
            "media.search",
        }


class TestShuffleAndRepeat:
    async def test_a_player_without_them_refuses(self) -> None:
        player = Spotify.__new__(Spotify)
        pc = Ref[MediaPlayer](Entity.create("spotify", "spotify", "pc", MediaPlayer, "PC"))
        with pytest.raises(InvalidArguments, match="has no shuffle"):
            await player.shuffle(pc, True)
        with pytest.raises(InvalidArguments, match="has no repeat"):
            await player.repeat(pc, "track")

    def test_args(self, ops: dict[str, OperationSpec]) -> None:
        on = {"player": "spotify.pc", "on": True}
        mode = {"player": "spotify.pc", "mode": "context"}
        assert ops["media.shuffle"].args.model_validate(on).model_dump() == on
        assert ops["media.repeat"].args.model_validate(mode).model_dump() == mode
        assert ops["media.shuffle"].entity_type is MediaPlayer


class TestDetailAndHome:
    async def test_a_source_without_them_refuses(self) -> None:
        source = Spotify.__new__(Spotify)
        with pytest.raises(InvalidArguments, match="has no detail"):
            await source.detail(LIBRARY, "spotify.library:1")
        with pytest.raises(InvalidArguments, match="has no home"):
            await source.home(LIBRARY)

    async def test_a_source_with_them_answers(self) -> None:
        source = Jellyfin.__new__(Jellyfin)
        detail = await source.detail(LIBRARY, SERIES.id)
        assert detail.item.backdrop == "s1/Backdrop/0"
        assert detail.sections[0].items[0].kind == "season"
        assert await source.home(LIBRARY) == (SEASONS,)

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
        assert item_id(LIBRARY, "spotify:track:1") == "spotify.library:spotify:track:1"
        assert split_item_id("spotify.library:spotify:track:1") == (
            "spotify.library",
            "spotify:track:1",
        )

    @pytest.mark.parametrize("bad", ["", "nocolon", ":abc", "src:"])
    def test_bad_id(self, bad: str) -> None:
        with pytest.raises(InvalidArguments):
            split_item_id(bad)

    def test_offset_cursor(self) -> None:
        assert (offset_cursor(None), offset_cursor("40")) == (0, 40)
        with pytest.raises(InvalidArguments):
            offset_cursor("-1")


MOVIE = MediaItem(
    id="jellyfin.library:m1",
    source="jellyfin.library",
    kind="movie",
    title="Heat",
    subtitle="1995",
)


class TestStream:
    def test_a_file_by_default(self) -> None:
        assert Stream(url="https://jf/1").kind == "url"

    def test_a_live_picture_names_its_video(self) -> None:
        live = Stream(kind="live", url="/api/video/webcam.desk/mse", video="webcam.desk")
        assert (live.duration, live.item, live.start) == (None, None, 0.0)
        with pytest.raises(ValidationError, match="video"):
            Stream(kind="live", url="/api/video/webcam.desk/mse")


class TestPlayer:
    def test_position_advances_while_playing(self) -> None:
        playing = MediaPlayer(
            state="playing", item=MOVIE, position=10, position_at=100, duration=60
        )
        assert playing.position_now(105) == 15
        assert playing.position_now(500) == 60
        paused = playing.model_copy(update={"state": "paused"})
        assert paused.position_now(105) == 10
        assert MediaPlayer(state="idle").position_now(105) is None

    def test_title_follows_the_item(self) -> None:
        playing = MediaPlayer(state="playing", item=MOVIE, title="stale")
        assert playing.title == MOVIE.title
        dumped = playing.model_dump()
        assert MediaPlayer.model_validate(dumped).title == MOVIE.title
        assert MediaPlayer.model_validate(dumped | {"item": None}).title is None
        other = MOVIE.model_copy(update={"title": "Ronin"})
        assert MediaPlayer.model_validate(dumped | {"item": other}).title == "Ronin"
        assert MediaPlayer(state="idle").title is None

    def test_a_live_picture_keeps_its_title_while_it_shows(self) -> None:
        live = MediaPlayer(state="playing", video="webcam.desk", title="Desk")
        assert (live.item, live.title) == (None, "Desk")
        dumped = live.model_dump()
        assert MediaPlayer.model_validate(dumped).title == "Desk"
        assert MediaPlayer.model_validate(dumped | {"video": None}).title is None
        assert MediaPlayer.model_validate(dumped | {"item": MOVIE}).title == MOVIE.title

    def test_shuffle_and_repeat_are_unknown_by_default(self) -> None:
        idle = MediaPlayer(state="idle")
        assert (idle.shuffle, idle.repeat) == (None, None)
        assert MediaPlayer(state="playing", shuffle=True, repeat="context").repeat == "context"
        with pytest.raises(ValidationError):
            MediaPlayer(state="playing", repeat="always")  # pyright: ignore[reportArgumentType]

    def test_item_backdrop_and_saved_are_unknown_by_default(self) -> None:
        assert (MOVIE.backdrop, MOVIE.saved) == (None, None)
        assert MOVIE.model_copy(update={"saved": True}).saved

    def test_types_are_contract_types(self) -> None:
        assert MediaPlayer.type_id("spotify") == "media_player"
        assert MediaSource.type_id("spotify") == "media_source"
        assert MediaPlayer.check_capabilities({"seek", "stream", "tracks"})

    def test_a_player_may_show_its_sound(self) -> None:
        assert MediaPlayer.check_capabilities({"play", "spectrum"}) == {"play", "spectrum"}
