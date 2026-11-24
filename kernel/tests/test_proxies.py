import pytest
from hello_plugin import HELLO, OTHER, Door, Hello, Lamp, LampState, Other, Radio, Speaker, Tower
from hub_assembly import TestHub
from shelter.registry import EntityRecord
from shelter_core import (
    ConnectionUnavailable,
    Entity,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PluginContractError,
    State,
)


@pytest.fixture
def hub() -> TestHub:
    return TestHub(HELLO, OTHER)


@pytest.fixture
async def home(hub: TestHub) -> Hello:
    home = await hub.start("home", "hello", Hello)
    home.add(Lamp("desk", effects=["Aurora", "Disco"]))
    home.add(Door("front"))
    home.add(Radio("radio"))
    return home


def held[E: Entity[State]](hub: TestHub, entity_id: str, cls: type[E]) -> E:
    entity = hub.registry.entity(entity_id)
    assert isinstance(entity, cls)
    return entity


class TestCalls:
    async def test_a_proxy_has_the_interface_s_type_and_reaches_the_entity(
        self, hub: TestHub, home: Hello
    ) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")

        assert isinstance(desk, Lamp)
        assert await desk.set(True, effect="Disco") == "home.desk True"
        assert held(hub, "home.desk", Lamp).calls == ["set True Disco"]

    async def test_a_proxy_reaches_methods_that_are_not_on_the_wire(
        self, hub: TestHub, home: Hello
    ) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")

        assert await desk.blink(3) == 3
        assert desk.brightest() == "desk at full"
        assert desk.effect_count == 2

    async def test_a_proxy_reads_the_entity_s_members(self, hub: TestHub, home: Hello) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")

        assert (desk.id, desk.connection, desk.local_id) == ("home.desk", "home", "desk")
        assert (desk.name, desk.guests, desk.status) == ("Desk", False, "live")
        assert desk.state.effects == ["Aurora", "Disco"]
        assert desk.types == ("hello.lamp",)

    async def test_a_proxy_call_runs_as_the_hub_without_confirmation(
        self, hub: TestHub, home: Hello
    ) -> None:
        await hub.proxies.get(Door, "home.front").unlock()

        assert held(hub, "home.front", Door).calls == ["unlock"]

    async def test_a_proxy_of_an_interface_reaches_each_plugin_s_entity(
        self, hub: TestHub, home: Hello
    ) -> None:
        other = await hub.start("other", "other", Other)
        tower = other.add(Tower("tower"))

        speakers = hub.proxies.all(Speaker)
        for speaker in speakers:
            await speaker.set_volume(4)

        assert sorted(speaker.id for speaker in speakers) == ["home.radio", "other.tower"]
        assert held(hub, "home.radio", Radio).calls == ["radio volume 4"]
        assert tower.calls == ["tower volume 4"]

    async def test_all_lists_every_known_entity_of_a_type(self, hub: TestHub, home: Hello) -> None:
        hub.know("attic", "hello")
        hub.restore(EntityRecord("attic.bulb", "Bulb", Lamp.types, False), LampState())

        assert [lamp.id for lamp in hub.proxies.all(Lamp)] == ["home.desk", "attic.bulb"]
        assert hub.proxies.all(Tower) == []

    async def test_a_proxy_cannot_change_the_entity(self, hub: TestHub, home: Hello) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")

        with pytest.raises(PluginContractError, match=r"home\.desk"):
            desk.update(on=True)
        with pytest.raises(PluginContractError, match=r"home\.desk"):
            desk.offline()
        assert held(hub, "home.desk", Lamp).state.on is False

    def test_a_helper_class_has_no_proxy(self, hub: TestHub) -> None:
        with pytest.raises(PluginContractError, match="helper"):
            hub.proxies.get(Entity, "home.desk")
        with pytest.raises(PluginContractError, match="helper"):
            hub.proxies.all(Entity)


class TestFinding:
    async def test_a_proxy_finds_the_entity_at_each_call(self, hub: TestHub, home: Hello) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")
        hub.stop("home")
        again = await hub.start("home", "hello", Hello)
        new_desk = again.add(Lamp("desk"))

        await desk.set(False)

        assert new_desk.calls == ["set False None"]

    async def test_a_proxy_of_a_stopped_connection_is_unavailable(
        self, hub: TestHub, home: Hello
    ) -> None:
        desk = hub.proxies.get(Lamp, "home.desk")
        hub.stop("home")

        with pytest.raises(ConnectionUnavailable, match="home"):
            await desk.set(True)
        with pytest.raises(ConnectionUnavailable, match="home"):
            _ = desk.state

    async def test_a_proxy_of_a_disabled_connection_is_unavailable(
        self, hub: TestHub, home: Hello
    ) -> None:
        hub.disable("home")

        with pytest.raises(ConnectionUnavailable, match="home"):
            await hub.proxies.get(Lamp, "home.desk").set(True)

    @pytest.mark.parametrize("entity_id", ["home.attic", "nowhere.desk"])
    async def test_a_proxy_of_an_unknown_entity_is_not_found(
        self, hub: TestHub, home: Hello, entity_id: str
    ) -> None:
        with pytest.raises(NotFound, match=entity_id):
            await hub.proxies.get(Lamp, entity_id).set(True)

    async def test_a_proxy_of_an_entity_of_another_type_is_not_found(
        self, hub: TestHub, home: Hello
    ) -> None:
        with pytest.raises(NotFound, match=r"home\.front"):
            await hub.proxies.get(Lamp, "home.front").set(True)


class TestBounds:
    async def test_a_slow_call_times_out(self, hub: TestHub, home: Hello) -> None:
        with pytest.raises(OperationTimeout, match="slow"):
            await hub.proxies.get(Lamp, "home.desk").slow()

    async def test_a_plugin_error_becomes_operation_failed(self, hub: TestHub, home: Hello) -> None:
        with pytest.raises(OperationFailed, match="bad state"):
            await hub.proxies.get(Lamp, "home.desk").fail()

    async def test_a_shelter_error_passes_through(self, hub: TestHub, home: Hello) -> None:
        with pytest.raises(NotFound, match="no such scene"):
            await hub.proxies.get(Lamp, "home.desk").missing()
