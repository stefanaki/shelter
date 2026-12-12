from abc import abstractmethod
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from hello_plugin import (
    OTHER,
    Door,
    Hello,
    Lamp,
    LampState,
    Other,
    Radio,
    Speaker,
    Tower,
    keep_down,
    store_attic,
)
from shelter.operations import Proxies
from shelter_core import (
    Caller,
    ConnectionUnavailable,
    Entity,
    Event,
    NotFound,
    OperationFailed,
    OperationTimeout,
    Plugin,
    PluginContractError,
    State,
    action,
)
from supervision import SupervisedHub, supervising


class Pressed(Event, package="hello"):
    pass


class Moody(Lamp, package="hello"):
    def update(self, **changes: object) -> None:
        super().update(**changes)

    def offline(self) -> None:
        super().offline()


class Shy(Lamp, package="hello"):
    @abstractmethod
    def _secret(self) -> None: ...


class Polite(Lamp, package="hello"):
    @action("Greet whoever asks.")
    async def greet(self, caller: Caller) -> str:
        return f"hello {caller.name}"


class Odd(Lamp, package="hello"):
    def subclass(self) -> str:
        return "odd"


# A connection adds only entities whose class is in its plugin's `types`.
HELLO = Plugin("hello", "Hello", Hello, types=[Lamp, Door, Radio, Moody, Polite])
PLUGINS = [HELLO, OTHER]


@asynccontextmanager
async def started_hub(tmp_path: Path) -> AsyncGenerator[tuple[SupervisedHub, Hello, Other]]:
    """The hub with the connections `home` and `other` running. `other` reaches the entities
    of `home` through its hub door."""
    async with supervising(tmp_path, PLUGINS) as hub:
        home = await hub.start("hello", "home", Hello)
        home.add(Lamp("desk", effects=["Aurora", "Disco"]))
        home.add(Door("front"))
        home.add(Radio("radio"))
        yield hub, home, await hub.start("other", "other", Other)


def held[E: Entity[State]](hub: SupervisedHub, entity_id: str, cls: type[E]) -> E:
    entity = hub.registry.entity(entity_id)
    assert isinstance(entity, cls)
    return entity


class TestCalls:
    async def test_a_proxy_has_the_interface_s_type_and_reaches_the_entity(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            desk = other.hub.get(Lamp, "home.desk")

            assert isinstance(desk, Lamp)
            assert await desk.set(True, effect="Disco") == "home.desk True"
            assert held(hub, "home.desk", Lamp).calls == ["set True Disco"]

    async def test_a_proxy_reaches_methods_that_are_not_on_the_wire(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            desk = other.hub.get(Lamp, "home.desk")

            assert await desk.blink(3) == 3
            assert desk.brightest() == "desk at full"
            assert desk.effect_count == 2

    async def test_a_proxy_reads_the_entity_s_members(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            desk = other.hub.get(Lamp, "home.desk")

            assert (desk.id, desk.connection, desk.local_id) == ("home.desk", "home", "desk")
            assert (desk.name, desk.guests, desk.status) == ("Desk", False, "live")
            assert desk.state.effects == ["Aurora", "Disco"]
            assert desk.types == ("hello.lamp",)

    async def test_a_proxy_passes_a_caller_parameter_as_an_argument(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, home, other):
            home.add(Polite("porch"))

            porch = other.hub.get(Polite, "home.porch")

            assert await porch.greet(Caller("owner", "other")) == "hello other"

    async def test_a_proxy_call_runs_as_the_hub_without_confirmation(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            await other.hub.get(Door, "home.front").unlock()

            assert held(hub, "home.front", Door).calls == ["unlock"]

    async def test_a_proxy_of_an_interface_reaches_each_plugin_s_entity(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            tower = other.add(Tower("tower"))

            speakers = other.hub.all(Speaker)
            for speaker in speakers:
                await speaker.set_volume(4)

            assert sorted(speaker.id for speaker in speakers) == ["home.radio", "other.tower"]
            assert held(hub, "home.radio", Radio).calls == ["radio volume 4"]
            assert tower.calls == ["tower volume 4"]

    async def test_all_lists_every_known_entity_of_a_type(self, tmp_path: Path) -> None:
        await store_attic(tmp_path)

        async with started_hub(tmp_path) as (_, _, other):
            lamps = other.hub.all(Lamp)

            assert [lamp.id for lamp in lamps] == ["attic.bulb", "home.desk"]
            assert other.hub.all(Tower) == []

    async def test_a_proxy_cannot_change_the_entity(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            desk = other.hub.get(Lamp, "home.desk")

            with pytest.raises(PluginContractError, match=r"home\.desk"):
                desk.update(on=True)
            with pytest.raises(PluginContractError, match=r"home\.desk"):
                desk.offline()
            assert held(hub, "home.desk", Lamp).state.on is False

    async def test_a_proxy_refuses_every_change_of_the_entity(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            desk = other.hub.get(Lamp, "home.desk")
            refusals: list[Callable[[], None]] = [
                lambda: setattr(desk, "state", LampState(on=True)),
                lambda: desk.emit(Pressed()),
                lambda: desk.attach("home", hub.registry),
                desk.detach,
            ]

            for refused in refusals:
                with pytest.raises(PluginContractError, match=r"home\.desk"):
                    refused()
            assert held(hub, "home.desk", Lamp).state.on is False

    async def test_an_entity_class_that_overrides_a_change_still_refuses_it(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, home, other):
            home.add(Moody("moody"))
            moody = other.hub.get(Moody, "home.moody")

            with pytest.raises(PluginContractError, match="update"):
                moody.update(on=True)
            with pytest.raises(PluginContractError, match="offline"):
                moody.offline()
            assert held(hub, "home.moody", Moody).status == "live"

    async def test_a_proxy_reaches_an_optional_interface_method(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            radio = other.hub.get(Speaker, "home.radio")
            await radio.set_volume(5)

            await radio.mute()

            assert held(hub, "home.radio", Radio).state.volume == 0

    async def test_an_interface_with_a_private_abstract_member_has_no_proxy(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(PluginContractError, match="_secret"):
                other.hub.get(Shy, "home.shy")

    async def test_an_interface_member_the_proxy_has_is_refused(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(PluginContractError, match="subclass"):
                other.hub.get(Odd, "home.odd")

    async def test_a_helper_class_has_no_proxy(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(PluginContractError, match="helper"):
                other.hub.get(Entity, "home.desk")
            with pytest.raises(PluginContractError, match="helper"):
                other.hub.all(Entity)


class TestFinding:
    async def test_a_proxy_finds_the_entity_at_each_call(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            desk = other.hub.get(Lamp, "home.desk")
            await hub.supervisor.change("home", {})
            await hub.until_status("home", "running")
            new_desk = hub.running("home", Hello).add(Lamp("desk"))

            await desk.set(False)

            assert new_desk.calls == ["set False None"]

    async def test_a_proxy_of_a_stopped_connection_is_unavailable(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            desk = other.hub.get(Lamp, "home.desk")
            await keep_down(hub, "home")

            with pytest.raises(ConnectionUnavailable, match="home"):
                await desk.set(True)
            with pytest.raises(ConnectionUnavailable, match="home"):
                _ = desk.state

    async def test_a_proxy_of_a_disabled_connection_is_unavailable(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            await hub.supervisor.set_enabled("home", False)

            with pytest.raises(ConnectionUnavailable, match="home"):
                await other.hub.get(Lamp, "home.desk").set(True)

    @pytest.mark.parametrize("entity_id", ["home.attic", "nowhere.desk"])
    async def test_a_proxy_of_an_unknown_entity_is_not_found(
        self, tmp_path: Path, entity_id: str
    ) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(NotFound, match=entity_id):
                await other.hub.get(Lamp, entity_id).set(True)

    async def test_a_proxy_of_an_entity_of_another_type_is_not_found(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(NotFound, match=r"home\.front"):
                await other.hub.get(Lamp, "home.front").set(True)


class TestBounds:
    async def test_a_slow_call_times_out(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(OperationTimeout, match="slow"):
                await other.hub.get(Lamp, "home.desk").slow()

    async def test_a_plugin_error_becomes_operation_failed(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(OperationFailed, match="bad state"):
                await other.hub.get(Lamp, "home.desk").fail()

    async def test_a_method_that_is_no_operation_has_the_default_bound(
        self, tmp_path: Path
    ) -> None:
        async with started_hub(tmp_path) as (hub, _, _):
            proxies = Proxies(hub.registry, hub.in_flight, method_timeout=0.01)

            with pytest.raises(OperationTimeout, match="linger"):
                await proxies.get(Lamp, "home.desk").linger()

    async def test_a_caller_bounds_a_method_that_is_no_operation(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (hub, _, other):
            proxies = Proxies(hub.registry, hub.in_flight, method_timeout=0.01)

            await proxies.get(Lamp, "home.desk", timeout=5).linger()
            with pytest.raises(OperationTimeout, match="linger"):
                await other.hub.get(Lamp, "home.desk", timeout=0.01).linger()

    @pytest.mark.parametrize("bound", [0, -1, float("inf"), float("nan")])
    async def test_a_bound_that_is_not_a_finite_positive_time_is_refused(
        self, tmp_path: Path, bound: float
    ) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(PluginContractError, match="timeout"):
                other.hub.get(Lamp, "home.desk", timeout=bound)

    async def test_a_caller_s_bound_leaves_an_operation_s_own(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(OperationTimeout, match="slow"):
                await other.hub.get(Lamp, "home.desk", timeout=5).slow()

    async def test_a_sync_member_s_error_becomes_operation_failed(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            desk = other.hub.get(Lamp, "home.desk")

            with pytest.raises(OperationFailed, match=r"broken on home\.desk failed: cracked"):
                desk.broken()
            with pytest.raises(OperationFailed, match=r"fragile on home\.desk failed: cracked"):
                _ = desk.fragile

    async def test_a_shelter_error_passes_through(self, tmp_path: Path) -> None:
        async with started_hub(tmp_path) as (_, _, other):
            with pytest.raises(NotFound, match="no such scene"):
                await other.hub.get(Lamp, "home.desk").missing()
