"""A Spotify account: its library, this machine's Soloist players, and the account's other
Connect devices (a phone) as players. The owner connects the account with a setup action;
the connection runs without one and says so in its health."""

import contextlib
import os
from pathlib import Path

from shelter_core import (
    Connection,
    ConnectionHost,
    OAuthCode,
    OAuthLogin,
    OpenUrl,
    ShelterError,
    action,
)
from shelter_media import LibraryState, PlayerState

from shelter_spotify import soloist_players
from shelter_spotify.entities import SpotifyLibrary, SpotifyPlayer
from shelter_spotify.items import Items
from shelter_spotify.library import AccountLibrary
from shelter_spotify.recorder import PwRecord
from shelter_spotify.settings import LIBRARY, SpotifySettings
from shelter_spotify.soloist import SoloistClient, websocket_connect
from shelter_spotify.soloist_players import SoloistDriver
from shelter_spotify.soloist_state import SoloistState
from shelter_spotify.spectrum_feed import SpectrumFeed
from shelter_spotify.web_driver import WebDriver
from shelter_spotify.web_players import POLL, WebPlayers
from shelter_spotify.webapi import AUTHORIZE_URL, SCOPES, WebApi

# Asks whose account it is until it knows; after that a run asks nothing.
ACCOUNT_SECONDS = 60.0


class Spotify(Connection[SpotifySettings]):
    def __init__(self, host: ConnectionHost[SpotifySettings]) -> None:
        super().__init__(host)
        settings = self.settings
        token = settings.refresh_token.get_secret_value() if settings.refresh_token else None
        self._api = WebApi(self.http, settings.client_id, token, self._keep_refresh_token)
        self._login = OAuthLogin(self, path="oauth", finish=self._finish)
        self._library_id = f"{self.id}.{LIBRARY}"
        self._items = Items(self._library_id)
        self._library = AccountLibrary(self._api, self.http, self._library_id, settings.name)
        self._library_entity = SpotifyLibrary(LIBRARY, settings.name, self._library)
        self._soloists: dict[str, SoloistDriver] = {}
        self._players: dict[str, SpotifyPlayer] = {}
        self._data_dirs: dict[str, Path] = {}
        for i, player in enumerate(settings.players):
            data = self._data_dirs[player.id] = soloist_players.data_dir(player, first=i == 0)
            client = SoloistClient(
                websocket_connect(data),
                lambda state, local_id=player.id: self._soloist_changed(local_id, state),
                self.log,
            )
            driver = SoloistDriver(player.name, client, self._api, self._items)
            self._soloists[player.id] = driver
            self._players[player.id] = SpotifyPlayer(
                player.id, player.name, driver, self._library_id, spectrum=True
            )
        self._web = WebPlayers(
            self._api,
            self.store,
            self._items,
            added=self._add_web_player,
            shown=self._show_web_player,
            reserved=[LIBRARY, *self._soloists],
            not_web=[*(p.name for p in settings.players), *settings.ignore],
        )

    async def start(self) -> None:
        # Starts without an account: the owner connects one on the running connection.
        self.add(self._library_entity).state = LibraryState()
        self.every(ACCOUNT_SECONDS, self._account)
        for player in self._players.values():
            self.add(player).offline()
        if self._soloists and self._soloist_problem() is None:
            await self._run_soloists()
        if self.settings.other_devices:
            await self._web.restore()
            self.every(POLL, self._web.poll)
        else:
            await self._web.forget()

    async def health(self) -> str | None:
        found = [self._api.problem]
        if missing := self._api.missing_scopes:
            found.append(f"connect the Spotify account again to allow {', '.join(missing)}")
        if self._soloists:
            found.append(self._soloist_problem())
        found += [
            soloist_players.unpaired(driver.name)
            for driver in self._soloists.values()
            if driver.client.state.logged_in is False
        ]
        return "; ".join(p for p in found if p) or None

    @action("Connect your Spotify account", setup=True)
    async def connect(self) -> OpenUrl:
        return self._login.start(AUTHORIZE_URL, client_id=self.settings.client_id, scopes=SCOPES)

    async def _finish(self, code: OAuthCode) -> None:
        await self._api.log_in(code.code, code.verifier, code.redirect_uri)
        try:
            await self._account(again=True)
        except ShelterError as err:
            # The login worked; the account job shows the name later.
            self.log.warning("reading the account after its login: %s", err)
        if self.settings.other_devices:
            with contextlib.suppress(ShelterError):  # polling lists them later
                await self._web.refresh()

    async def _account(self, *, again: bool = False) -> None:
        """Show which account the library is; a revoked login shows in health."""
        if self._api.problem is not None:
            return
        me = await self._library.me(again=again)
        self._library_entity.state = LibraryState(server=me.display_name or me.id)

    async def _keep_refresh_token(self, token: str) -> None:
        await self.save_settings(refresh_token=token)

    def _soloist_problem(self) -> str | None:
        """What keeps the Soloist players from running, if anything."""
        if self.settings.soloist_api_key is None:
            return "add the Soloist API key (soloist_api_key)"
        binary = self.settings.soloist_binary.expanduser()
        if not os.access(binary, os.X_OK):
            return f"no Soloist program at {binary}"
        return None

    async def _run_soloists(self) -> None:
        assert self.settings.soloist_api_key is not None
        env = {soloist_players.KEY_ENV: self.settings.soloist_api_key.get_secret_value()}
        for i, player in enumerate(self.settings.players):
            data = self._data_dirs[player.id]
            await self.processes.ensure(
                player.id,
                soloist_players.argv(self.settings.soloist_binary, player, data, first=i == 0),
                env=env,
                fatal_exit_codes=soloist_players.FATAL_EXITS,
                restart_seconds=soloist_players.RESTART_SECONDS,
            )
            self.spawn(self._soloists[player.id].client.run())
        sinks = {f"{self.id}.{p.id}": p.pipewire_device or None for p in self.settings.players}
        spectrum = SpectrumFeed(self, sinks, PwRecord(), self.log)
        self.spawn(spectrum.run())

    def _soloist_changed(self, local_id: str, state: SoloistState) -> None:
        # None: starting, stopped, or not paired (health says which).
        self._players[local_id].show(soloist_players.player_value(state, self._items))

    def _add_web_player(self, local_id: str, name: str) -> None:
        driver = WebDriver(local_id, name, self._web, self._api, self._items)
        player = SpotifyPlayer(local_id, name, driver, self._library_id, spectrum=False)
        self._players[local_id] = player
        self.add(player).offline()

    def _show_web_player(self, local_id: str, state: PlayerState | None) -> None:
        self._players[local_id].show(state)
