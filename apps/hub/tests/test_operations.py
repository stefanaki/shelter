from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from hello_plugin import (
    HELLO,
    OTHER,
    PLUGINS,
    Door,
    Hello,
    Lamp,
    Other,
    Radio,
    Tower,
    keep_down,
    store_attic,
)
from pydantic import JsonValue
from shelter_core import (
    Caller,
    ConfirmationRequired,
    ConnectionUnavailable,
    InvalidArguments,
    Issue,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Range,
    action,
    query,
)
from supervision import GUEST, Kernel, supervising


class Home:
    """The `home` connection of `hello`, with its entities."""

    def __init__(self, connection: Hello) -> None:
        self.connection = connection
        self.desk = connection.add(
            Lamp(
                "desk",
                guests=True,
                effects=["Aurora"],
                color_temp_range=Range(min=2500, max=6500),
            )
        )
        self.hall = connection.add(Lamp("hall"))
        self.front = connection.add(Door("front", guests=True))
        self.back = connection.add(Door("back"))
        self.radio = connection.add(Radio("radio", guests=True))

    def calls(self) -> list[str]:
        return [
            *self.desk.calls,
            *self.hall.calls,
            *self.front.calls,
            *self.back.calls,
            *self.radio.calls,
        ]


@asynccontextmanager
async def hub(tmp_path: Path) -> AsyncGenerator[tuple[Kernel, Home]]:
    """The hub with the connection `home` running."""
    async with supervising(tmp_path, PLUGINS) as kernel:
        yield kernel, Home(await kernel.start("hello", "home", Hello))


class TestTargets:
    async def test_a_call_runs_on_the_entity_it_targets(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            cabin = await kernel.start("hello", "cabin", Hello)
            desk = cabin.add(Lamp("desk"))

            assert await kernel.call("cabin.desk", "hello.lamp.set", {"on": True}) == (
                "cabin.desk True"
            )
            assert desk.calls == ["set True None"]
            assert home.calls() == []

    async def test_an_interface_operation_runs_on_the_entity_of_either_plugin(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, home):
            other = await kernel.start("other", "other", Other)
            tower = other.add(Tower("tower"))

            await kernel.call("other.tower", "audio.speaker.set_volume", {"level": 3})
            await kernel.call("home.radio", "audio.speaker.set_volume", {"level": 5}, GUEST)

            assert tower.calls == ["tower volume 3"]
            assert home.radio.calls == ["radio volume 5"]

    async def test_a_connection_operation_runs_on_the_connection_it_targets(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            await kernel.start("hello", "cabin", Hello)

            assert await kernel.call("cabin", "hello.scan", {"seconds": 2}) == ["cabin", "2"]
            assert await kernel.call("home", "hello.scan") == ["home", "1"]

    async def test_an_unknown_operation_is_not_found(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(NotFound, match=r"hello\.nope"):
                await kernel.call("home", "hello.nope")

    @pytest.mark.parametrize("target", ["home.attic", "nowhere.desk", "desk"])
    async def test_an_unknown_entity_is_not_found(self, tmp_path: Path, target: str) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(NotFound, match=target):
                await kernel.call(target, "hello.lamp.set", {"on": True})

    @pytest.mark.parametrize("target", ["home.front", "home.radio"])
    async def test_an_entity_of_another_type_is_refused(self, tmp_path: Path, target: str) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(InvalidArguments, match=target):
                await kernel.call(target, "hello.lamp.set", {"on": True})
            assert home.calls() == []

    async def test_an_entity_of_another_plugin_is_refused(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            other = await kernel.start("other", "other", Other)
            other.add(Tower("tower"))

            with pytest.raises(InvalidArguments, match=r"other\.tower"):
                await kernel.call("other.tower", "hello.lamp.set", {"on": True})

    async def test_a_connection_of_another_plugin_is_refused(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await kernel.start("other", "other", Other)

            with pytest.raises(InvalidArguments, match="other"):
                await kernel.call("other", "hello.scan")

    async def test_an_unknown_connection_is_not_found(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(NotFound, match="cabin"):
                await kernel.call("cabin", "hello.scan")


class TestDown:
    async def test_an_entity_of_a_stopped_connection_is_unavailable(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await keep_down(kernel, "home")

            with pytest.raises(ConnectionUnavailable, match="home"):
                await kernel.call("home.desk", "hello.lamp.set", {"on": True})

    async def test_a_restored_entity_is_unavailable_until_its_connection_starts(
        self, tmp_path: Path
    ) -> None:
        await store_attic(tmp_path)

        async with supervising(tmp_path, PLUGINS) as kernel:
            bulb = kernel.registry.state("attic.bulb")
            assert bulb is not None and bulb.status == "restored"
            with pytest.raises(ConnectionUnavailable, match="attic"):
                await kernel.call("attic.bulb", "hello.lamp.set", {"on": True})

    async def test_an_entity_of_a_disabled_connection_is_unavailable(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await kernel.supervisor.set_enabled("home", False)

            with pytest.raises(ConnectionUnavailable, match="home"):
                await kernel.call("home.desk", "hello.lamp.set", {"on": True})

    async def test_an_entity_of_a_removed_connection_is_not_found(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await kernel.supervisor.remove("home")

            with pytest.raises(NotFound, match=r"home\.desk"):
                await kernel.call("home.desk", "hello.lamp.set", {"on": True})

    async def test_a_connection_that_does_not_run_is_unavailable(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await keep_down(kernel, "home")

            with pytest.raises(ConnectionUnavailable, match="home"):
                await kernel.call("home", "hello.scan")


class TestArguments:
    async def test_a_value_the_entity_offers_reaches_the_method(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            args: dict[str, JsonValue] = {"on": True, "effect": "Aurora"}
            await kernel.call("home.desk", "hello.lamp.set", args, GUEST)

            assert home.desk.calls == ["set True Aurora"]

    @pytest.mark.parametrize(
        ("args", "error"),
        [
            ({}, "on"),
            ({"on": "maybe"}, "on"),
            ({"on": True, "colour": "red"}, "colour"),
            ({"on": True, "effect": "Disco"}, "Disco"),
        ],
    )
    async def test_invalid_arguments_are_refused(
        self, tmp_path: Path, args: dict[str, JsonValue], error: str
    ) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(InvalidArguments, match=error):
                await kernel.call("home.desk", "hello.lamp.set", args)
            assert home.calls() == []

    async def test_an_entity_that_offers_nothing_refuses_every_value(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(InvalidArguments, match="Aurora"):
                await kernel.call("home.hall", "hello.lamp.set", {"on": True, "effect": "Aurora"})

    async def test_a_value_the_entity_does_not_offer_gives_an_issue_at_its_parameter(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(InvalidArguments) as refused:
                await kernel.call("home.desk", "hello.lamp.set", {"on": True, "effect": "Disco"})

            assert str(refused.value) == (
                "hello.lamp.set: effect='Disco' is not offered by home.desk"
            )
            assert refused.value.issues == (
                Issue(
                    loc=("effect",),
                    type="not_offered",
                    message="'Disco' is not offered by home.desk",
                    ctx={"entity": "home.desk", "offered": ["Aurora"]},
                ),
            )

    async def test_a_value_inside_the_entity_s_range_passes(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            for kelvin in (2500, 6500):
                await kernel.call("home.desk", "hello.lamp.set_white", {"kelvin": kelvin})

            assert home.desk.calls == ["set_white 2500", "set_white 6500"]

    @pytest.mark.parametrize(
        ("kelvin", "type", "message", "ctx"),
        [
            (
                2499,
                "greater_than_equal",
                "Input should be greater than or equal to 2500",
                {"ge": 2500},
            ),
            (6501, "less_than_equal", "Input should be less than or equal to 6500", {"le": 6500}),
        ],
    )
    async def test_a_value_outside_the_entity_s_range_gives_an_issue_at_its_parameter(
        self,
        tmp_path: Path,
        kelvin: int,
        type: str,
        message: str,
        ctx: dict[str, JsonValue],
    ) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(InvalidArguments) as refused:
                await kernel.call("home.desk", "hello.lamp.set_white", {"kelvin": kelvin})

            outside = f"kelvin={kelvin} is outside 2500 to 6500 for home.desk"
            assert str(refused.value) == f"hello.lamp.set_white: {outside}"
            assert refused.value.issues == (
                Issue(loc=("kelvin",), type=type, message=message, ctx=ctx),
            )
            assert home.calls() == []

    async def test_an_entity_without_the_range_bounds_nothing(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            await kernel.call("home.hall", "hello.lamp.set_white", {"kelvin": 9000})

            assert home.hall.calls == ["set_white 9000"]

    async def test_the_limits_follow_the_entity_s_state_now(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            home.desk.update(effects=["Disco"])

            await kernel.call("home.desk", "hello.lamp.set", {"on": True, "effect": "Disco"})
            with pytest.raises(InvalidArguments, match="Aurora"):
                await kernel.call("home.desk", "hello.lamp.set", {"on": True, "effect": "Aurora"})


class TestEntityArguments:
    async def test_an_entity_argument_arrives_as_a_proxy_of_its_type(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            cabin = await kernel.start("hello", "cabin", Hello)
            cabin.add(Door("porch"))

            await kernel.call("home.desk", "hello.lamp.follow", {"door": "cabin.porch"})

            assert home.desk.calls == ["follow cabin.porch locked=True"]

    @pytest.mark.parametrize("door", ["home.radio", "home.attic", "nowhere.door"])
    async def test_an_entity_argument_must_name_an_entity_of_its_type(
        self, tmp_path: Path, door: str
    ) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(InvalidArguments, match=door):
                await kernel.call("home.desk", "hello.lamp.follow", {"door": door})
            assert home.calls() == []

    async def test_an_entity_argument_of_a_down_connection_is_unavailable(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            cabin = await kernel.start("hello", "cabin", Hello)
            cabin.add(Door("porch"))
            await keep_down(kernel, "cabin")

            with pytest.raises(ConnectionUnavailable, match="cabin"):
                await kernel.call("home.desk", "hello.lamp.follow", {"door": "cabin.porch"})


class TestRoles:
    async def test_an_operation_is_given_its_caller(self, tmp_path: Path) -> None:
        phone = Caller("guest", "Phone", "c1")
        async with hub(tmp_path) as (kernel, _):
            assert await kernel.call("home", "hello.asker", {}, phone) == "guest Phone c1"
            with pytest.raises(InvalidArguments):
                await kernel.call("home", "hello.asker", {"caller": "c2"}, phone)

    async def test_a_guest_needs_a_guest_operation(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(PermissionDenied, match="guests"):
                await kernel.call("home.front", "hello.door.unlock", {}, GUEST, confirmed=True)
            with pytest.raises(PermissionDenied, match="guests"):
                await kernel.call("home", "hello.scan", {}, GUEST)
            assert home.calls() == []

    async def test_a_guest_needs_a_target_visible_to_guests(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(PermissionDenied, match=r"home\.hall"):
                await kernel.call("home.hall", "hello.lamp.set", {"on": True}, GUEST)
            assert home.calls() == []

    async def test_a_guest_needs_every_entity_it_names_to_be_visible_to_guests(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, home):
            await kernel.call("home.desk", "hello.lamp.follow", {"door": "home.front"}, GUEST)
            with pytest.raises(PermissionDenied, match=r"home\.back"):
                await kernel.call("home.desk", "hello.lamp.follow", {"door": "home.back"}, GUEST)

            assert home.desk.calls == ["follow home.front locked=True"]

    @pytest.mark.parametrize(
        ("target", "args"),
        [
            ("home.hall", {"on": True, "effect": "Nope"}),
            ("home.back", {"on": True}),
            ("home.attic", {"on": True}),
        ],
        ids=["value it does not offer", "another type", "unknown"],
    )
    async def test_a_guest_learns_nothing_of_a_target_it_may_not_see(
        self, tmp_path: Path, target: str, args: dict[str, JsonValue]
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(PermissionDenied) as refused:
                await kernel.call(target, "hello.lamp.set", args, GUEST)

            assert str(refused.value) == f"hello.lamp.set: {target} is not visible to guests"

    async def test_a_guest_learns_nothing_of_an_entity_argument_it_may_not_see(
        self, tmp_path: Path
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            cabin = await kernel.start("hello", "cabin", Hello)
            cabin.add(Door("porch"))
            await keep_down(kernel, "cabin")

            for door in ("cabin.porch", "cabin.attic"):
                with pytest.raises(PermissionDenied) as refused:
                    await kernel.call("home.desk", "hello.lamp.follow", {"door": door}, GUEST)
                assert str(refused.value) == f"hello.lamp.follow: {door} is not visible to guests"

    async def test_the_owner_s_override_decides_what_guests_see(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            await kernel.supervisor.set_guests("home.hall", True)
            await kernel.supervisor.set_guests("home.desk", False)

            await kernel.call("home.hall", "hello.lamp.set", {"on": True}, GUEST)
            with pytest.raises(PermissionDenied, match=r"home\.desk"):
                await kernel.call("home.desk", "hello.lamp.set", {"on": True}, GUEST)

    async def test_a_confirm_operation_needs_approval(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, home):
            with pytest.raises(ConfirmationRequired):
                await kernel.call("home.front", "hello.door.unlock")
            assert home.calls() == []

            await kernel.call("home.front", "hello.door.unlock", confirmed=True)
            assert home.front.calls == ["unlock"]


class TestBounds:
    async def test_a_slow_operation_times_out(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(OperationTimeout, match=r"hello\.lamp\.slow"):
                await kernel.call("home.desk", "hello.lamp.slow")

    async def test_a_plugin_error_becomes_operation_failed(
        self, tmp_path: Path, caplog: pytest.LogCaptureFixture
    ) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(OperationFailed, match="bad state"):
                await kernel.call("home.desk", "hello.lamp.fail")
            with pytest.raises(OperationFailed, match="TimeoutError"):
                await kernel.call("home.desk", "hello.lamp.inner_timeout")
            assert "bad state" in caplog.text

    async def test_a_shelter_error_passes_through(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            with pytest.raises(NotFound, match="no such scene"):
                await kernel.call("home.desk", "hello.lamp.missing")


class Desk:
    def __init__(self) -> None:
        self.calls: list[str] = []

    @action("Rename the hub.", agent=False)
    async def rename(self, name: str) -> str:
        self.calls.append(name)
        return name


class Chatty:
    @action("Say hello.")
    async def hello(self) -> None:
        pass


class Open:
    @query("Anyone may read this.", guests=True)
    async def read(self) -> None:
        pass


class TestKernelOperations:
    async def test_a_kernel_operation_runs_for_an_owner_on_its_namespace(
        self, tmp_path: Path
    ) -> None:
        async with supervising(tmp_path, PLUGINS) as kernel:
            desk = Desk()
            kernel.operations.add_kernel("connections", desk)

            renamed = await kernel.call("connections", "connections.rename", {"name": "home"})

            assert renamed == "home"
            assert desk.calls == ["home"]
            with pytest.raises(PermissionDenied):
                await kernel.call("connections", "connections.rename", {"name": "x"}, GUEST)

    async def test_a_kernel_operation_targets_only_its_namespace(self, tmp_path: Path) -> None:
        async with hub(tmp_path) as (kernel, _):
            kernel.operations.add_kernel("connections", Desk())

            with pytest.raises(NotFound, match="home"):
                await kernel.call("home", "connections.rename", {"name": "x"})

    @pytest.mark.parametrize("handlers", [Chatty(), Open()], ids=["agent tool", "guests"])
    async def test_a_kernel_operation_is_owner_only_and_no_agent_tool(
        self, tmp_path: Path, handlers: object
    ) -> None:
        async with supervising(tmp_path, PLUGINS) as kernel:
            with pytest.raises(RuntimeError, match="owner-only"):
                kernel.operations.add_kernel("clients", handlers)

    async def test_a_kernel_namespace_is_neither_a_plugin_nor_taken_twice(
        self, tmp_path: Path
    ) -> None:
        async with supervising(tmp_path, PLUGINS) as kernel:
            with pytest.raises(RuntimeError, match="hello"):
                kernel.operations.add_kernel("hello", Desk())
            kernel.operations.add_kernel("connections", Desk())
            with pytest.raises(RuntimeError, match="connections"):
                kernel.operations.add_kernel("connections", Desk())


async def test_a_kernel_namespace_is_refused_to_a_plugin(tmp_path: Path) -> None:
    pairing = Plugin("pairing", "Pairing", Hello, types=[Lamp, Door])

    with pytest.raises(PluginContractError, match="pairing"):
        async with supervising(tmp_path, [pairing]):
            pass


async def test_a_plugin_id_is_installed_once(tmp_path: Path) -> None:
    with pytest.raises(PluginContractError, match="hello"):
        async with supervising(tmp_path, [HELLO, OTHER, HELLO]):
            pass
