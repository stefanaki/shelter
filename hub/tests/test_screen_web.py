"""A web client as a screen (§6.3): the shell on a phone or a laptop is a player of its own,
named after the client, never a TV's, and gone once its client has been away a while.

The TV, the media source and the app are the doubles of `test_screen`.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from live import NOTES, Running, serve
from shelter.config import Config
from shelter.screen import Screen
from shelter_core import Plugin
from shelter_core.tv import Television
from test_screen import (
    FILM,
    LIBRARY,
    SCREEN,
    App,
    Telly,
    home_with,
    library,
    run,
    status,
    until,
    value,
)

WEB = "screen.owner_phone"  # the test's clients are named "owner phone"


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with home_with(tmp_path) as running:
        yield running


@pytest.fixture
async def app(home: Running) -> AsyncIterator[App]:
    tv_app = App(await home.connect(await home.token()))
    yield tv_app
    await tv_app.close()


@pytest.fixture
async def web(home: Running) -> AsyncIterator[App]:
    client = await join(home)
    yield client
    await client.close()


async def test_a_web_client_is_its_own_player_even_at_a_tv_s_address(
    home: Running, app: App, web: App
) -> None:
    await app.hello()
    await until(lambda: app.player == "screen.tv")

    assert web.player == WEB
    assert value(home, WEB).state == "idle"
    assert home.hub.state.get(WEB) is not None


async def test_a_web_player_asks_the_source_for_what_a_browser_plays(
    home: Running, web: App
) -> None:
    await run(home, "media.play", player=WEB, item=FILM)

    assert library(home).requests[-1].profile.name == "browser"
    assert web.last()["command"] == "play"
    assert value(home, WEB).state == "playing"


async def test_a_play_the_browser_blocks_loads_paused(home: Running, web: App) -> None:
    web.blocked = True

    await run(home, "media.play", player=WEB, item=FILM)

    assert value(home, WEB).state == "paused"
    assert value(home, WEB).position == 600


async def join(home: Running) -> App:
    client = App(await home.connect(await home.token()))
    await client.hello(profile="browser", kind="web")
    await until(lambda: client.player == WEB)
    return client


async def test_a_web_player_stays_through_a_reload(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Screen, "web_grace", 0.3)
    async with home_with(tmp_path) as home:
        await (await join(home)).close()
        await until(lambda: status(home, WEB) == "offline")
        again = await join(home)
        # Past the first absence's grace: its removal must not take the player back.
        await asyncio.sleep(0.6)

        assert status(home, WEB) == "live"
        await again.close()


async def test_a_short_return_restarts_the_grace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Screen, "web_grace", 0.5)
    async with home_with(tmp_path) as home:
        await (await join(home)).close()
        await asyncio.sleep(0.3)
        await (await join(home)).close()
        # The first absence's grace has passed, the second's has not.
        await asyncio.sleep(0.35)

        assert status(home, WEB) == "offline"
        await until(lambda: home.hub.state.get(WEB) is None)


async def test_a_web_player_goes_once_its_client_has_been_away(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Screen, "web_grace", 0.1)
    async with home_with(tmp_path) as home:
        await (await join(home)).close()

        await until(lambda: home.hub.state.get(WEB) is None)


class OwnersTv(Telly):
    """A TV whose screen takes the id the web client's player has, at the client's address."""

    async def start(self) -> None:
        tv = Television(on=True, volume=12, muted=False, address=self.settings.address)
        self.entities.add("owner_phone", Television, "Owner's TV").set(tv)


OWNERS_TV = Plugin("owners", "Owner's TV", OwnersTv, types=[])


async def test_a_tv_taking_the_id_leaves_a_web_client_a_player_of_its_own(tmp_path: Path) -> None:
    config = Config(plugins={"screen": {}})
    async with serve(tmp_path, [NOTES, SCREEN, LIBRARY, OWNERS_TV], config) as home:
        web = await join(home)

        await home.hub.connections.add("owners", {})

        await until(lambda: web.player == "screen.owner_phone_2")
        assert status(home, "screen.owner_phone_2") == "live"
        assert value(home, WEB).state == "off"  # the TV's, not the web client's
        await web.close()


async def test_a_play_elsewhere_starts_after_the_stop_here_reached_the_source(
    home: Running, app: App, web: App
) -> None:
    await app.hello()
    await until(lambda: app.player == "screen.tv")
    await run(home, "media.play", player=WEB, item=FILM)
    await until(lambda: "progress playing" in library(home).events)
    library(home).events.clear()

    # "Play on…" in the web app: stop here, then, on the same socket, play on the TV.
    await web.report("idle", position=1234)
    call = {"player": "screen.tv", "item": FILM, "resume": True}
    await web.ws.send(json.dumps({"type": "call", "id": 99, "op": "media.play", "args": call}))

    await until(lambda: "stream" in library(home).events)
    assert library(home).events[:2] == ["progress stopped", "stream"]
    stopped = [r for r in library(home).reports if r[2] == "stopped"]
    assert stopped[-1][1] == 1234
