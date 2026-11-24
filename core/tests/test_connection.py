import pytest
from core_doubles import Host
from shelter_core import (
    Body,
    ChannelClient,
    Connection,
    Entity,
    Plugin,
    PluginContractError,
    PublicRequest,
    RouteRequest,
    RouteResponse,
    Settings,
    State,
    action,
    connection_operations,
)


class SpeakerState(State):
    volume: int


class Speaker(Entity[SpeakerState], package="box"):
    @action("Set a speaker's volume")
    async def set_volume(self, level: int) -> None:
        self.update(volume=level)


class BoxSettings(Settings):
    host: str = "box.local"


class Box(Connection[BoxSettings]):
    async def start(self) -> None:
        self.add(Speaker("kitchen", name="Kitchen")).state = SpeakerState(volume=10)


def new_box() -> tuple[Box, Host[BoxSettings]]:
    host = Host(BoxSettings())
    return Box(host), host


async def nothing() -> None: ...


async def empty(request: RouteRequest) -> RouteResponse:
    return RouteResponse()


async def anonymous(request: PublicRequest) -> RouteResponse:
    return RouteResponse()


class Silent:
    """A channel handler that ignores every message."""

    def opened(self, client: ChannelClient, hello: Body) -> None: ...
    def message(self, client: ChannelClient, msg: Body) -> None: ...
    def closed(self, client: ChannelClient) -> None: ...


class TestConnection:
    def test_members_come_from_the_host(self) -> None:
        box, host = new_box()
        assert (box.id, box.settings.host, box.log.name) == ("box", "box.local", "test.box")
        assert box.locale == "el"
        assert box.http is host.http and box.store is host.store
        assert box.processes is host.processes and box.hub is host.hub

    async def test_background_work_and_settings_go_to_the_host(self) -> None:
        box, host = new_box()

        box.every(15, nothing)
        box.every(60, nothing, now=False)
        await box.save_settings(host="10.0.0.2")
        coro = nothing()
        box.spawn(coro)
        coro.close()

        assert host.jobs == [(15, nothing, True), (60, nothing, False)]
        assert host.saved == [{"host": "10.0.0.2"}]
        assert box.settings.host == "10.0.0.2"
        assert host.spawned == [coro]

    async def test_health_and_stop_default_to_nothing(self) -> None:
        box, _ = new_box()
        assert await box.health() is None
        await box.stop()

    async def test_its_entities_are_added_through_the_host(self) -> None:
        box, host = new_box()
        await box.start()

        kitchen = box.entities["kitchen"]
        assert isinstance(kitchen, Speaker)
        await kitchen.set_volume(30)

        assert host.reported == [
            ("box.kitchen", SpeakerState(volume=10), "live"),
            ("box.kitchen", SpeakerState(volume=30), "live"),
        ]

    async def test_a_removed_entity_reports_no_more(self) -> None:
        box, host = new_box()
        await box.start()
        kitchen = box.entities["kitchen"]

        box.remove("kitchen")
        kitchen.offline()

        assert "kitchen" not in box.entities
        assert [status for _, _, status in host.reported] == ["live"]

    def test_a_channel_is_named_after_the_connection(self) -> None:
        box, host = new_box()
        handler = Silent()

        assert box.channel("spectrum", handler) == "box.spectrum"
        assert host.channels == {"spectrum": handler}

    def test_a_route_is_for_owners_by_default(self) -> None:
        box, host = new_box()

        box.route("image/{ref}", empty)
        box.route("stream/{path:path}", empty, guests=True, timeout=20)

        image, stream = host.routes["image/{ref}"], host.routes["stream/{path:path}"]
        assert (image.guests, image.timeout) == (False, 10.0)
        assert (stream.guests, stream.timeout) == (True, 20)

    def test_a_public_route_is_registered_apart(self) -> None:
        box, host = new_box()

        box.public_route("oauth", anonymous, timeout=30)

        assert host.routes == {}
        assert host.public_routes["oauth"].timeout == 30

    def test_a_connection_must_start(self) -> None:
        class Idle(Connection[Settings]):
            pass

        with pytest.raises(PluginContractError, match="Idle does not implement start"):
            Plugin("idle", "Idle", Idle)

    def test_a_decorated_member_of_connection_is_no_operation(self) -> None:
        class Odd(Box):
            @action("Stop the box")
            async def stop(self) -> None: ...

        with pytest.raises(PluginContractError, match="stop: a member of Connection"):
            connection_operations(Odd, "odd")
