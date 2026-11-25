"""The account's library, `spotify.library`, and its players, `spotify.player`: the Soloist
players on this machine and the account's other Connect devices."""

from shelter_core import Caller, InvalidArguments, Percent, action, query
from shelter_media import (
    Command,
    Cursor,
    Image,
    ItemId,
    Library,
    LibraryState,
    MediaDetail,
    MediaPage,
    MediaSection,
    MediaSort,
    Playable,
    Player,
    PlayerFeatures,
    PlayerState,
    Position,
    Repeat,
    SearchKinds,
    SearchText,
    Stream,
    StreamRequest,
    Track,
    TrackKind,
    offset_cursor,
    split_item_id,
)

from shelter_spotify.detail import detail
from shelter_spotify.driver import RESTART_AFTER, Driver
from shelter_spotify.items import URI, track_uri
from shelter_spotify.library import AccountLibrary


class SpotifyLibrary(Library[LibraryState], type_name="library"):
    def __init__(self, local_id: str, name: str, library: AccountLibrary) -> None:
        super().__init__(local_id, name=name, guests=True)
        self._library = library

    def _native(self, item: str) -> str:
        source, native = split_item_id(item)
        if source != self.id:
            raise InvalidArguments(f"{item} is not from {self.id}")
        return native

    async def browse(
        self,
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        if sort is not None or reverse or unwatched:
            raise InvalidArguments("Spotify lists can't be sorted or filtered")
        if node is None:
            return self._library.root()
        return await self._library.browse(self._native(node), node, offset_cursor(cursor))

    async def search(
        self, query: SearchText, cursor: Cursor | None = None, kinds: SearchKinds | None = None
    ) -> MediaPage:
        return await self._library.search(query, offset_cursor(cursor), kinds)

    async def detail(self, item: ItemId) -> MediaDetail:
        return await detail(self._library, self._native(item))

    async def home(self) -> tuple[MediaSection, ...]:
        return await self._library.home()

    async def image(self, ref: str, width: int | None) -> Image:
        return await self._library.image(ref)

    async def stream(self, request: StreamRequest) -> Stream:
        raise InvalidArguments("Spotify items play only on Spotify players")

    @action(
        "Save a Spotify track or album to the account's library (a liked song, a saved "
        "album), or remove it.",
        guests=True,
    )
    async def save(self, item: ItemId, saved: bool) -> None:
        await self._library.save(self._native(item), saved)


class SpotifyPlayer(Player[PlayerState], type_name="player"):
    """A player that plays the items of `library` (its entity id) through `driver`.
    `spectrum`: its sound is on the connection's spectrum channel."""

    def __init__(
        self, local_id: str, name: str, driver: Driver, library: str, *, spectrum: bool
    ) -> None:
        super().__init__(local_id, name=name, guests=True)
        self._driver = driver
        self._library = library
        self._features = PlayerFeatures(seek=True, skip=True, spectrum=spectrum)
        self._before_mute: int | None = None

    def show(self, state: PlayerState | None) -> None:
        """What it plays; None while it cannot be used (not running, not listed, not paired)."""
        if state is None:
            self.offline()
        else:
            self.state = state.model_copy(update={"features": self._features})

    def _own(self, item: str) -> str:
        source, native = split_item_id(item)
        if source != self._library:
            raise InvalidArguments("Spotify players play Spotify items only")
        return native

    async def play(self, item: Playable, caller: Caller, resume: bool = True) -> None:
        native = self._own(item)
        context, _, track = native.partition("|")
        if track:
            await self._driver.play(native, context, track)
        elif native.startswith("spotify:track:"):
            await self._driver.play(native, None, native)
        elif URI.match(native):
            await self._driver.play(native, None, None)
        else:
            raise InvalidArguments(f"{native!r} can't be played")

    async def control(self, command: Command) -> None:
        now = await self._driver.now()
        if command == "toggle":
            command = "pause" if now.playing else "play"
        if command == "previous" and now.position > RESTART_AFTER:
            return await self._driver.seek(0)
        await self._driver.control(command, now)

    async def seek(self, position: Position) -> None:
        await self._driver.seek(position * 1000)

    async def volume(self, level: Percent | None = None, muted: bool | None = None) -> None:
        # Spotify has no mute: muting sets the volume to 0, unmuting sets it back.
        if muted:
            if current := (await self._driver.now()).volume:
                self._before_mute = current
            return await self._driver.volume(0)
        if level is None and muted is False:
            level = self._before_mute
        if level is not None:
            self._before_mute = None
            await self._driver.volume(level)

    async def select_track(self, kind: TrackKind, track: Track | None = None) -> None:
        raise InvalidArguments(f"{self.name} has no audio or subtitle tracks to choose")

    async def shuffle(self, on: bool) -> None:
        await self._driver.shuffle(on)

    async def repeat(self, mode: Repeat) -> None:
        await self._driver.repeat(mode)

    @action("Play a Spotify track after the current one on a Spotify player.", guests=True)
    async def add_to_queue(self, item: ItemId) -> None:
        uri = track_uri(self._own(item))
        if not uri.startswith("spotify:track:"):
            raise InvalidArguments("only Spotify tracks can be queued")
        await self._driver.add_to_queue(uri)

    @query(
        "What plays next on a Spotify player, from the next track on. Empty while the "
        "player is not the one the account plays on.",
        guests=True,
        agent=True,
    )
    async def queue(self) -> MediaPage:
        shown = await self._driver.queue()
        return MediaPage(source=self._library, title="Queue", items=shown)

    @action(
        "Make a Spotify player the one Spotify plays on, without starting playback.",
        guests=True,
    )
    async def activate(self) -> None:
        await self._driver.activate()
