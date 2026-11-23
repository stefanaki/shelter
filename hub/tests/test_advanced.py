"""The advanced tier (§4.7): a connection reaches other connections' entities, operations,
the catalog, media sources and clients through `self.hub` and `self.clients`."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from live import NOTES, WAIT, Note, Running, call, receive_until, send_channel, serve, synced
from shelter.operations import KERNEL_NAMESPACES
from shelter_core import (
    Body,
    ChannelClient,
    Connection,
    EntityState,
    InvalidArguments,
    NotFound,
    Plugin,
    PluginContractError,
    Ref,
    Scope,
    Settings,
    media,
)
from shelter_core.media import MediaPage, MediaSource, PlayerProfile, Stream, StreamRequest

PROFILE = PlayerProfile(name="test", containers=("mp4",), video_codecs=("h264",), audio_codecs=())


class WatchSettings(Settings):
    pass


class Watcher(Connection[WatchSettings]):
    def __init__(self, scope: Scope, settings: WatchSettings) -> None:
        super().__init__(scope, settings)
        self.notes: list[tuple[str, str]] = []
        self.topology: list[str] = []

    async def start(self) -> None:
        self.entities.add("log", Note, "Log").set(Note(text=""))
        self.hub.on_change(self._note, type=Note)
        self.hub.on_entities(self.topology.append)
        self.clients.register("watch", _Greeter())

    def _note(self, entity_id: str, old: EntityState | None, new: EntityState) -> None:
        if isinstance(new.value, Note) and not entity_id.startswith("watcher."):
            self.notes.append((entity_id, new.value.text))


class _Greeter:
    def opened(self, client: ChannelClient, hello: Body) -> None:
        client.send("watch", {"address": client.address, "hello": hello})

    def message(self, client: ChannelClient, msg: Body) -> None:
        client.send("watch", {"echo": msg})

    def closed(self, client: ChannelClient) -> None:
        pass


WATCHER = Plugin("watcher", "Watcher", Watcher, types=[Note])


class LibrarySettings(Settings):
    pass


class Library(Connection[LibrarySettings], media.Source):
    def __init__(self, scope: Scope, settings: LibrarySettings) -> None:
        super().__init__(scope, settings)
        self.reports: list[tuple[str, float, str, str | None]] = []

    async def start(self) -> None:
        self.entities.add("films", MediaSource, "Films").set(MediaSource())

    async def browse(
        self,
        source: Ref[MediaSource],
        node: media.ItemId | None = None,
        cursor: media.Cursor | None = None,
        sort: media.MediaSort | None = None,
        unwatched: bool = False,
        reverse: bool = False,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def search(
        self,
        source: Ref[MediaSource],
        query: media.SearchText,
        cursor: media.Cursor | None = None,
        kinds: media.SearchKinds | None = None,
    ) -> MediaPage:
        return MediaPage(source=source.id, items=())

    async def stream(self, source: Ref[MediaSource], request: StreamRequest) -> Stream:
        _, native = media.split_item_id(request.item)
        url = f"http://films.test/{native}.mp4?for={request.profile.name}"
        return Stream(url=url, session="s1")

    async def progress(
        self,
        source: Ref[MediaSource],
        item: media.ItemId,
        position: float,
        state: media.PlayState,
        session: str | None,
    ) -> None:
        self.reports.append((item, position, state, session))


LIBRARY = Plugin("library", "Library", Library, types=[MediaSource])


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Running]:
    async with serve(tmp_path, [NOTES, WATCHER, LIBRARY]) as running:
        await running.hub.connections.add("watcher", {})
        await running.hub.connections.add("library", {})
        await until_status(running, "watcher", "running")
        await until_status(running, "library", "running")
        yield running


async def until_status(running: Running, connection: str, status: str) -> None:
    async with asyncio.timeout(WAIT):
        while (await running.hub.connections.get(connection)).status != status:  # noqa: ASYNC110
            await asyncio.sleep(0.01)


def watcher(running: Running) -> Watcher:
    _, instance = running.hub.operations.target("watcher.log")
    assert isinstance(instance, Watcher)
    return instance


def library(running: Running) -> Library:
    _, instance = running.hub.operations.target("library.films")
    assert isinstance(instance, Library)
    return instance


async def test_a_connection_reads_and_follows_other_connections_entities(home: Running) -> None:
    hub = watcher(home).hub
    shopping = hub.state("notes.shopping")
    assert shopping is not None
    assert (shopping.value, shopping.status) == (Note(text="milk"), "live")
    assert {e.id for e in hub.entities(Note)} == {"notes.shopping", "notes.diary", "watcher.log"}
    assert [e.id for e in hub.entities(MediaSource)] == ["library.films"]
    diary: list[str] = []
    hub.on_change(lambda entity_id, old, new: diary.append(entity_id), entity="notes.diary")

    ws, _ = await synced(home)
    async with ws:
        await call(ws, 1, "notes.write", note="notes.shopping", text="bread")
        await call(ws, 2, "notes.write", note="notes.diary", text="dear")
        await call(ws, 3, "notes.add", local_id="todo")

    assert watcher(home).notes == [
        ("notes.shopping", "bread"),
        ("notes.diary", "dear"),
        ("notes.todo", ""),
    ]
    assert diary == ["notes.diary"]
    assert "notes" in watcher(home).topology


async def test_a_connection_runs_operations_as_the_hub(home: Running) -> None:
    # Owner-only, and run without a client.
    assert await watcher(home).hub.run("notes.write", {"note": "notes.diary", "text": "x"}) == "x"

    diary = home.hub.state.get("notes.diary")
    assert diary is not None
    assert diary.value == Note(text="x")


async def test_a_connection_streams_an_item_and_reports_progress_to_its_source(
    home: Running,
) -> None:
    hub = watcher(home).hub
    stream = await hub.stream(StreamRequest(item="library.films:42", profile=PROFILE))
    await hub.progress("library.films:42", 12.5, "playing", stream.session)

    assert stream.url == "http://films.test/42.mp4?for=test"
    assert library(home).reports == [("library.films:42", 12.5, "playing", "s1")]


async def test_a_connection_talks_with_clients_on_its_channel(home: Running) -> None:
    ws, _ = await synced(home)
    guest, _ = await synced(home, "guest")
    async with ws, guest:
        await send_channel(ws, "watch", n=1)
        greeting = (await receive_until(ws, "channel", channel="watch"))[-1]
        assert greeting["address"] == "127.0.0.1"
        assert greeting["hello"] == {"n": 1}
        await send_channel(ws, "watch", n=2)
        echo = (await receive_until(ws, "channel", channel="watch"))[-1]
        assert echo["echo"] == {"n": 2}

        await send_channel(guest, "watch")
        await receive_until(guest, "channel", channel="watch")
        watcher(home).clients.broadcast("watch", {"news": 1}, role="owner")
        assert (await receive_until(ws, "channel", channel="watch"))[-1]["news"] == 1
        # The guest gets only the call's result.
        assert [m["type"] for m in await call(guest, 1, "notes.ping")] == ["result"]

    with pytest.raises(PluginContractError, match="not its own"):
        watcher(home).clients.broadcast("pairing", {})


async def test_a_stopped_connection_s_channel_and_listeners_are_gone(home: Running) -> None:
    stopped = watcher(home)
    await home.hub.connections.set_enabled("watcher", False)
    await until_status(home, "watcher", "stopped")
    heard = len(stopped.topology)

    ws, _ = await synced(home)
    async with ws:
        await send_channel(ws, "watch", n=1)
        seen = await call(ws, 1, "notes.write", note="notes.shopping", text="tea")
        assert all(m["type"] != "channel" for m in seen)
        assert stopped.notes == []

        # Its channel was free to register again; the client opens it anew.
        await home.hub.connections.set_enabled("watcher", True)
        await until_status(home, "watcher", "running")
        await send_channel(ws, "watch", n=2)
        greeting = (await receive_until(ws, "channel", channel="watch"))[-1]
        assert greeting["hello"] == {"n": 2}
    assert len(stopped.topology) == heard


async def test_the_catalog_checks_a_call_without_running_it(home: Running) -> None:
    catalog = watcher(home).hub.catalog
    catalog.validate("notes.write", {"note": "notes.diary", "text": "x"})

    assert catalog.spec("notes.write").meta.guests
    diary = home.hub.state.get("notes.diary")
    assert diary is not None
    assert diary.value == Note(text="secret")
    with pytest.raises(NotFound):
        catalog.spec("notes.erase")
    with pytest.raises(NotFound):
        catalog.validate("notes.erase", {})
    refused = [
        {"note": "notes.diary"},
        {"note": "notes.diary", "text": "x", "colour": "red"},
        {"note": "notes.nothing", "text": "x"},
        {"note": "ghost.diary", "text": "x"},
        {"note": "library.films", "text": "x"},
    ]
    for args in refused:
        with pytest.raises(InvalidArguments):
            catalog.validate("notes.write", args)


async def test_the_catalog_lists_the_plugins_operations_without_the_kernels(
    home: Running,
) -> None:
    ids = [spec.id for spec in watcher(home).hub.catalog.operations()]

    assert ids == sorted(ids)
    assert {"notes.write", "notes.ping", "media.browse"} <= set(ids)
    assert not [op for op in ids if op.partition(".")[0] in KERNEL_NAMESPACES]


async def test_the_catalog_schema_offers_the_entities_and_connections_that_serve_it(
    home: Running,
) -> None:
    catalog = watcher(home).hub.catalog
    write = catalog.schema("notes.write")
    assert write["properties"]["note"]["enum"] == ["notes.diary", "notes.shopping"]  # type: ignore[index]
    assert "connection" not in catalog.schema("notes.ping")["properties"]  # type: ignore[operator]

    await home.hub.connections.add("notes", {}, connection="notes_2")
    await until_status(home, "notes_2", "running")

    ping = catalog.schema("notes.ping")
    assert ping["properties"]["connection"]["enum"] == ["notes", "notes_2"]  # type: ignore[index]
    assert ping["required"] == ["connection"]
    assert catalog.schema("notes.write")["properties"]["note"]["enum"] == [  # type: ignore[index]
        "notes.diary",
        "notes.shopping",
        "notes_2.diary",
        "notes_2.shopping",
    ]
    with pytest.raises(NotFound):
        catalog.schema("notes.erase")


async def test_the_catalog_accepts_an_entity_of_a_stopped_connection(home: Running) -> None:
    catalog = watcher(home).hub.catalog
    await home.hub.connections.set_enabled("notes", False)
    await until_status(home, "notes", "stopped")

    catalog.validate("notes.write", {"note": "notes.diary", "text": "x"})
    catalog.validate("notes.ping", {})
    catalog.validate("notes.ping", {"connection": "notes"})
    with pytest.raises(InvalidArguments):
        catalog.validate("notes.write", {"note": "notes.diary"})
    with pytest.raises(InvalidArguments):
        catalog.validate("notes.write", {"note": "ghost.diary", "text": "x"})
    with pytest.raises(InvalidArguments):
        catalog.validate("notes.ping", {"connection": "ghost"})


async def test_the_catalog_refuses_a_connection_whose_plugin_lacks_the_operation(
    home: Running,
) -> None:
    catalog = watcher(home).hub.catalog
    await home.hub.connections.set_enabled("library", False)
    await until_status(home, "library", "stopped")

    for connection in ("library", "watcher"):
        with pytest.raises(InvalidArguments):
            catalog.validate("notes.ping", {"connection": connection})
