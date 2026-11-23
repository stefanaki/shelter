"""Spotify: an account's library as a `media_source` entity, and its players as
`media_player` entities: this machine's Soloist players and the account's other Connect
devices (a phone). Log in to the account, then browse its playlists, albums and liked songs,
search, show the artwork, save tracks and albums, and play."""

import asyncio
import contextlib
import os
from collections.abc import Mapping, Sequence
from pathlib import Path

import httpx
from shelter_core import (
    Connection,
    InvalidArguments,
    NotFound,
    OAuth,
    OperationFailed,
    OperationTimeout,
    Page,
    Pkce,
    Plugin,
    Ref,
    Scope,
    ShelterError,
    action,
    describe_error,
    media,
    query,
)
from shelter_core.media import (
    Cursor,
    Image,
    ItemId,
    MediaDetail,
    MediaPage,
    MediaPlayer,
    MediaSection,
    MediaSort,
    MediaSource,
    Repeat,
    SearchKinds,
    SearchText,
    offset_cursor,
    split_item_id,
)

from shelter_spotify import players
from shelter_spotify.detail import detail
from shelter_spotify.driver import CAPABILITIES, RESTART_AFTER, Driver
from shelter_spotify.items import IMAGE_REF, URI, Items, track_uri
from shelter_spotify.library import Library
from shelter_spotify.players import SoloistDriver
from shelter_spotify.recorder import PwRecord
from shelter_spotify.settings import LIBRARY, SpotifySettings
from shelter_spotify.soloist import SoloistClient, websocket_connect
from shelter_spotify.soloist_state import SoloistState
from shelter_spotify.spectrum_feed import SpectrumFeed
from shelter_spotify.web_driver import WebDriver
from shelter_spotify.web_players import POLL, WebPlayers
from shelter_spotify.webapi import WebApi, authorize_url

# Asks whose account it is until it knows; after that a run asks nothing.
ACCOUNT_SECONDS = 60.0
IMAGES = "https://i.scdn.co/image"
IMAGE_TIMEOUT = 10.0
# Logins started and not finished; the hub forgets a login after 10 minutes anyway.
MAX_LOGINS = 8
PAGE = "music"
# A Soloist player plays on this machine, so its sound can be shown (`spectrum` topics).
SOLOIST_CAPABILITIES = (*CAPABILITIES, "spectrum")


class Spotify(Connection[SpotifySettings], media.Player, media.Source, OAuth):
    def __init__(self, scope: Scope, settings: SpotifySettings) -> None:
        super().__init__(scope, settings)
        token = settings.refresh_token.get_secret_value() if settings.refresh_token else None
        self.api = WebApi(self.http, settings.client_id, token, self._keep_refresh_token)
        self._source = f"{self.id}.{LIBRARY}"
        self.library = Library(self.api, self._source, settings.name)
        self._logins: dict[str, Pkce] = {}
        self._items = Items(self._source)
        self._players: dict[str, SoloistDriver] = {}
        self._data_dirs: dict[str, Path] = {}
        for i, player in enumerate(settings.players):
            data = self._data_dirs[player.id] = players.data_dir(player, first=i == 0)
            client = SoloistClient(
                websocket_connect(data),
                lambda state, local_id=player.id: self._soloist_changed(local_id, state),
                self.log,
            )
            self._players[player.id] = SoloistDriver(player.name, client, self.api, self._items)
        self._spectrum = SpectrumFeed(
            self.id,
            {f"{self.id}.{p.id}": p.pipewire_device or None for p in settings.players},
            PwRecord(),
            self.log,
        )
        self._web = WebPlayers(
            self.api,
            self.entities,
            self.store,
            self._items,
            reserved=[LIBRARY, *self._players],
            not_web=[*(p.name for p in settings.players), *settings.ignore],
        )
        self._before_mute: dict[str, int] = {}

    async def start(self) -> None:
        # Starts without an account: the owner connects one on the running connection.
        self.entities.add(
            LIBRARY,
            MediaSource,
            self.settings.name,
            capabilities=("browse", "search"),
            guests=True,
        ).set(MediaSource())
        self.every(ACCOUNT_SECONDS, self._account)
        for player in self.settings.players:
            self.entities.add(
                player.id,
                MediaPlayer,
                player.name,
                capabilities=SOLOIST_CAPABILITIES,
                guests=True,
            ).offline()
        if self._players and self._soloist_problem() is None:
            await self._run_players()
        if self.settings.other_devices:
            await self._web.restore()
            self.every(POLL, self._web.poll)
        else:
            await self._web.forget()

    def pages(self) -> Sequence[Page]:
        return [
            Page(
                PAGE,
                self.settings.name,
                icon="music-notes",
                guests=True,
                entities=[LIBRARY, *self._players, *self._web.local_ids()],
                queries=["home", "browse", "search", "detail", "queue"],
            )
        ]

    def _soloist_problem(self) -> str | None:
        """What keeps the Soloist players from running, if anything."""
        if self.settings.soloist_api_key is None:
            return "add the Soloist API key (soloist_api_key)"
        binary = self.settings.soloist_binary.expanduser()
        if not os.access(binary, os.X_OK):
            return f"no Soloist program at {binary}"
        return None

    async def _run_players(self) -> None:
        assert self.settings.soloist_api_key is not None
        env = {players.KEY_ENV: self.settings.soloist_api_key.get_secret_value()}
        for i, player in enumerate(self.settings.players):
            data = self._data_dirs[player.id]
            await self.processes.ensure(
                player.id,
                players.argv(self.settings.soloist_binary, player, data, first=i == 0),
                env=env,
                fatal_exit_codes=players.FATAL_EXITS,
                restart_seconds=players.RESTART_SECONDS,
            )
            self.spawn(self._players[player.id].client.run())
        self.clients.register(self._spectrum.topics.channel, self._spectrum.topics)
        self.spawn(self._spectrum.run())

    async def health(self) -> str | None:
        found = [self.api.problem]
        if missing := self.api.missing_scopes:
            found.append(f"connect the Spotify account again to allow {', '.join(missing)}")
        if self._players:
            found.append(self._soloist_problem())
        found += [
            players.unpaired(p.name)
            for p in self._players.values()
            if p.client.state.logged_in is False
        ]
        return "; ".join(p for p in found if p) or None

    def _soloist_changed(self, local_id: str, state: SoloistState) -> None:
        handle = self.entities[local_id]
        value = players.player_value(state, self._items)
        if value is None:
            handle.offline()  # starting, stopped, or not paired (health says which)
        else:
            handle.set(value)

    async def _account(self, *, again: bool = False) -> None:
        """Show which account the library is; a revoked login shows in health."""
        if self.api.problem is not None:
            return
        me = await self.library.me(again=again)
        self.entities[LIBRARY].set(MediaSource(server=me.display_name or me.id))

    async def _keep_refresh_token(self, token: str) -> None:
        await self.save_settings(refresh_token=token)

    # -- the account --

    async def oauth_start(self, redirect_uri: str, state: str) -> str:
        while len(self._logins) >= MAX_LOGINS:
            del self._logins[next(iter(self._logins))]
        pkce = self._logins[state] = Pkce.new()
        return authorize_url(self.settings.client_id, redirect_uri, state, pkce.challenge)

    async def oauth_finish(self, redirect_uri: str, params: Mapping[str, str]) -> None:
        pkce = self._logins.pop(params.get("state", ""), None)
        if error := params.get("error"):
            raise InvalidArguments(f"Spotify: {error}")
        if pkce is None:
            raise InvalidArguments("this connection did not start that login; start again")
        code = params.get("code")
        if not code:
            raise InvalidArguments("Spotify sent no code")
        await self.api.log_in(code, pkce.verifier, redirect_uri)
        try:
            await self._account(again=True)
        except ShelterError as err:
            # The login worked; the account job shows the name later.
            self.log.warning("reading the account after its login: %s", err)
        if self.settings.other_devices:
            with contextlib.suppress(ShelterError):  # polling lists them later
                await self._web.refresh()

    # -- browse and search --

    def _native(self, source: Ref[MediaSource], item: str) -> str:
        source_id, native = split_item_id(item)
        if source_id != source.id:
            raise InvalidArguments(f"{item} is not from {source.id}")
        return native

    async def browse(
        self,
        source: Ref[MediaSource],
        node: ItemId | None = None,
        cursor: Cursor | None = None,
        sort: MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        if sort is not None or reverse or unwatched:
            raise InvalidArguments("Spotify lists can't be sorted or filtered")
        if node is None:
            return self.library.root()
        return await self.library.browse(self._native(source, node), node, offset_cursor(cursor))

    async def search(
        self,
        source: Ref[MediaSource],
        query: SearchText,
        cursor: Cursor | None = None,
        kinds: SearchKinds | None = None,
    ) -> MediaPage:
        return await self.library.search(query, offset_cursor(cursor), kinds)

    async def detail(self, source: Ref[MediaSource], item: ItemId) -> MediaDetail:
        return await detail(self.library, self._native(source, item))

    async def home(self, source: Ref[MediaSource]) -> tuple[MediaSection, ...]:
        return await self.library.home()

    @action(
        "Save a Spotify track or album to the account's library (a liked song, a saved "
        "album), or remove it.",
        guests=True,
    )
    async def save(self, source: Ref[MediaSource], item: ItemId, saved: bool) -> None:
        await self.library.save(self._native(source, item), saved)

    async def image(self, source: Ref[MediaSource], ref: str, width: int | None) -> Image:
        # Spotify has a few fixed sizes; the items name the one near a cover's.
        if not IMAGE_REF.match(ref):
            raise NotFound(f"no image {ref!r}")
        try:
            async with asyncio.timeout(IMAGE_TIMEOUT):
                response = await self.http.get(f"{IMAGES}/{ref}")
        except TimeoutError:
            raise OperationTimeout(
                f"Spotify's images did not answer in {IMAGE_TIMEOUT:g} s"
            ) from None
        except httpx.HTTPError as err:
            raise OperationFailed(
                f"Spotify's images cannot be reached: {describe_error(err)}"
            ) from err
        if response.status_code == 404:
            raise NotFound(f"no image {ref!r}")
        if not response.is_success:
            raise OperationFailed(f"Spotify's images answered {response.status_code}")
        content_type = response.headers.get("content-type", "image/jpeg").split(";")[0].strip()
        return Image(response.content, content_type)

    # -- playing --

    def _player(self, player: Ref[MediaPlayer]) -> Driver:
        if (soloist := self._players.get(player.local_id)) is not None:
            return soloist
        if (name := self._web.name(player.local_id)) is not None:
            return WebDriver(player.local_id, name, self._web, self.api, self._items)
        raise InvalidArguments(f"{player.id} is not a Spotify player")

    def _own(self, item: str) -> str:
        source, native = split_item_id(item)
        if source != self._source:
            raise InvalidArguments("Spotify players play Spotify items only")
        return native

    async def play(self, player: Ref[MediaPlayer], item: ItemId, resume: bool = True) -> None:
        driver = self._player(player)
        native = self._own(item)
        context, _, track = native.partition("|")
        if track:
            await driver.play(native, context, track)
        elif native.startswith("spotify:track:"):
            await driver.play(native, None, native)
        elif URI.match(native):
            await driver.play(native, None, None)
        else:
            raise InvalidArguments(f"{native!r} can't be played")

    async def control(self, player: Ref[MediaPlayer], command: media.Command) -> None:
        driver = self._player(player)
        now = await driver.now()
        if command == "toggle":
            command = "pause" if now.playing else "play"
        if command == "previous" and now.position > RESTART_AFTER:
            return await driver.seek(0)
        await driver.control(command, now)

    async def seek(self, player: Ref[MediaPlayer], position: media.Position) -> None:
        await self._player(player).seek(position * 1000)

    async def volume(
        self, player: Ref[MediaPlayer], level: int | None = None, muted: bool | None = None
    ) -> None:
        # Spotify has no mute: muting sets the volume to 0, unmuting sets it back.
        driver = self._player(player)
        if muted:
            if current := (await driver.now()).volume:
                self._before_mute[player.local_id] = current
            return await driver.volume(0)
        if level is None and muted is False:
            level = self._before_mute.get(player.local_id)
        if level is not None:
            self._before_mute.pop(player.local_id, None)
            await driver.volume(level)

    async def select_track(
        self, player: Ref[MediaPlayer], kind: media.TrackKind, track: media.Track | None = None
    ) -> None:
        raise InvalidArguments(f"{player.id} has no audio or subtitle tracks to choose")

    async def shuffle(self, player: Ref[MediaPlayer], on: bool) -> None:
        await self._player(player).shuffle(on)

    async def repeat(self, player: Ref[MediaPlayer], mode: Repeat) -> None:
        await self._player(player).repeat(mode)

    @action("Play a Spotify track after the current one on a Spotify player.", guests=True)
    async def add_to_queue(self, player: Ref[MediaPlayer], item: ItemId) -> None:
        driver = self._player(player)
        native = self._own(item)
        uri = track_uri(native)
        if not uri.startswith("spotify:track:"):
            raise InvalidArguments("only Spotify tracks can be queued")
        await driver.add_to_queue(uri)

    @query(
        "What plays next on a Spotify player, from the next track on. Empty while the "
        "player is not the one the account plays on.",
        guests=True,
        agent=True,
    )
    async def queue(self, player: Ref[MediaPlayer]) -> MediaPage:
        shown = await self._player(player).queue()
        return MediaPage(source=self._source, title="Queue", items=shown)

    @action(
        "Make a Spotify player the one Spotify plays on, without starting playback.",
        guests=True,
    )
    async def activate(self, player: Ref[MediaPlayer]) -> None:
        await self._player(player).activate()


PLUGIN = Plugin(
    "spotify",
    "Spotify",
    Spotify,
    guidance=(
        "Music. Its items play only on Spotify players. Playing an album, playlist or "
        "artist plays all of it; a track found inside one continues with the rest. "
        "Playlists the person only follows can be played, but their tracks can't be listed. "
        "Search returns at most 10 results per type. spotify.queue lists what plays next; "
        "media.shuffle, media.repeat and spotify.add_to_queue change it. spotify.save "
        "adds a track or album to the account's library."
    ),
)
