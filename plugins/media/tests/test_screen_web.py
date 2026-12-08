import asyncio
import dataclasses
import json
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from live import Running
from screen_home import (
    FILM,
    HERE,
    OWNER,
    QUICK,
    TV,
    App,
    QuickMedia,
    app_on,
    films,
    home_with,
    status,
    until,
    value,
)
from shelter_core import Connection, Percent, Plugin, Settings
from shelter_media import PlayerState
from shelter_media.tv import Command, Message, Tv, TvState
from shelter_media_plugin.screen.entity import FEATURES

WEB = "media.owner_phone"  # the test's clients are named "owner phone"


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with home_with(tmp_path) as running:
        yield running


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    tv_app = await app_on(home)
    yield tv_app
    await tv_app.close()


@pytest.fixture
async def web(home: Running) -> AsyncIterator[App]:
    client = await join(home)
    yield client
    await client.close()


async def join(home: Running, token: str | None = None, player: str = WEB) -> App:
    """A tab of the shell. `token`: the paired client it belongs to; a new one if None."""
    client = App(await home.connect(token or await home.token()))
    await client.hello(profile="browser", kind="web")
    await until(lambda: client.player == player)
    return client


async def play_here(home: Running) -> None:
    await home.hub.call(WEB, "media.player.play", {"item": FILM}, OWNER)


def grace(monkeypatch: pytest.MonkeyPatch, seconds: float) -> None:
    monkeypatch.setattr(QuickMedia, "timeouts", dataclasses.replace(QUICK, web_grace=seconds))


async def test_a_web_client_is_its_own_player_even_at_a_tv_s_address(
    home: Running, app: App, web: App
) -> None:
    await app.hello()
    await until(lambda: app.player == TV)

    assert web.player == WEB
    assert value(home, WEB) == PlayerState(state="idle", features=FEATURES)


async def test_a_web_player_asks_the_source_for_what_a_browser_plays(
    home: Running, web: App
) -> None:
    await play_here(home)

    assert films(home).requests[-1].profile.name == "browser"
    assert web.last()["command"] == "play"
    assert value(home, WEB).state == "playing"


async def test_a_play_the_browser_blocks_loads_paused(home: Running, web: App) -> None:
    web.blocked = True

    await play_here(home)

    assert value(home, WEB).state == "paused"
    assert value(home, WEB).position == 600


async def test_a_web_player_stays_through_a_reload(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    grace(monkeypatch, 0.3)
    async with home_with(tmp_path) as home:
        token = await home.token()
        await (await join(home, token)).close()
        await until(lambda: status(home, WEB) == "offline")
        again = await join(home, token)
        # Past the first absence's grace: its removal must not take the player back.
        await asyncio.sleep(0.6)

        assert status(home, WEB) == "live"
        await again.close()


async def test_a_short_return_restarts_the_grace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    grace(monkeypatch, 0.5)
    async with home_with(tmp_path) as home:
        token = await home.token()
        await (await join(home, token)).close()
        await asyncio.sleep(0.3)
        await (await join(home, token)).close()
        # The first absence's grace has passed, the second's has not.
        await asyncio.sleep(0.35)

        assert status(home, WEB) == "offline"
        await until(lambda: status(home, WEB) is None)


async def test_a_web_player_is_kept_for_its_own_client_only(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    grace(monkeypatch, 5.0)
    async with home_with(tmp_path) as home:
        owner = await home.token()
        await (await join(home, owner)).close()
        await until(lambda: status(home, WEB) == "offline")
        # Names are no ids: a guest's client may be named "owner phone" too.
        _, guest = await home.hub.clients.create("owner phone", "guest")

        other = await join(home, guest, player=f"{WEB}_2")
        back = await join(home, owner)

        assert status(home, WEB) == status(home, f"{WEB}_2") == "live"
        await other.close()
        await back.close()


async def test_a_stopped_media_connection_leaves_no_grace_running(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    grace(monkeypatch, 60.0)
    async with home_with(tmp_path) as home:
        before = asyncio.all_tasks()
        await (await join(home)).close()
        await until(lambda: status(home, WEB) == "offline")

        await home.hub.supervisor.set_enabled("media", False)

        await until(lambda: not asyncio.all_tasks() - before)


async def test_a_web_player_goes_once_its_client_has_been_away(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    grace(monkeypatch, 0.1)
    async with home_with(tmp_path) as home:
        await (await join(home)).close()

        await until(lambda: status(home, WEB) is None)


class OwnersTv(Tv[TvState], package="owners", type_name="tv"):
    """A TV whose screen takes the id the web client's player has, at the client's address."""

    def __init__(self) -> None:
        super().__init__("owner_phone", name="Owner's TV")

    async def power(self, on: bool) -> None:
        pass

    async def open(self, app: str | None = None, input: str | None = None) -> None:
        pass

    async def remote(self, command: Command | None = None, volume: Percent | None = None) -> None:
        pass

    async def toast(self, message: Message) -> None:
        pass


class Owners(Connection[Settings]):
    async def start(self) -> None:
        self.add(OwnersTv()).state = TvState(on=True, volume=12, muted=False, address=HERE)


OWNERS = Plugin("owners", "Owner's TV", Owners, types=[OwnersTv])


async def test_a_tv_taking_the_id_leaves_a_web_client_a_player_of_its_own(
    tmp_path: Path,
) -> None:
    async with home_with(tmp_path, tv=False, plugins=[OWNERS]) as home:
        web = await join(home)

        await home.hub.start("owners", "owners", Owners)

        await until(lambda: web.player == "media.owner_phone_2")
        assert status(home, "media.owner_phone_2") == "live"
        assert value(home, WEB) == PlayerState(state="off", features=FEATURES)  # the TV's
        await web.close()


async def test_a_play_elsewhere_starts_after_the_stop_here_reached_the_source(
    home: Running, app: App, web: App
) -> None:
    await app.hello()
    await until(lambda: app.player == TV)
    await play_here(home)
    await until(lambda: "progress playing" in films(home).calls)
    films(home).calls.clear()

    # "Play on…" in the web app: stop here, then, on the same socket, play on the TV.
    await web.report("idle", position=1234)
    args = {"item": FILM, "resume": True}
    call = {"type": "call", "id": 99, "target": TV, "op": "media.player.play", "args": args}
    await web.ws.send(json.dumps(call))

    await until(lambda: "stream" in films(home).calls)
    assert films(home).calls[:2] == ["progress stopped", "stream"]
    stopped = [report for report in films(home).reports if report[2] == "stopped"]
    assert stopped[-1][1] == 1234


async def test_an_owner_web_player_is_hidden_from_guests(home: Running, web: App) -> None:
    info = home.hub.registry.info(WEB)
    assert info is not None and not info.guests
    _, guest_token = await home.hub.clients.create("Guest phone", "guest")
    guest_web = await join(home, guest_token, player="media.guest_phone")
    guest_info = home.hub.registry.info("media.guest_phone")
    assert guest_info is not None and guest_info.guests
    await guest_web.close()
