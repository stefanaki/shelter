import asyncio
import logging
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Annotated

import httpx
import pytest
from pydantic import JsonValue
from shelter.caller import Caller
from shelter.operations import Operations
from shelter_core import (
    Clients,
    ConfirmationRequired,
    Connection,
    ConnectionUnavailable,
    Contract,
    Entities,
    Entity,
    EntityType,
    Hub,
    InvalidArguments,
    Issue,
    Locale,
    NotFound,
    OperationFailed,
    OperationTimeout,
    Option,
    PermissionDenied,
    Plugin,
    PluginContractError,
    Processes,
    Range,
    Ref,
    Routes,
    Scope,
    Settings,
    Store,
    Streams,
    action,
    query,
)

OWNER = Caller("owner", "phone")
GUEST = Caller("guest", "visitor")


class Speaker(EntityType, contract=True):
    volume: int


class Speakers(Contract, namespace="speakers", entity_type=Speaker):
    @action("Set a speaker's volume", guests=True)
    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...


class Lamp(EntityType, capabilities={"effects"}):
    on: bool


class Door(EntityType):
    locked: bool


class HelloSettings(Settings):
    pass


class Hello(Connection[HelloSettings], Speakers):
    def __init__(self, scope: Scope, settings: HelloSettings) -> None:
        super().__init__(scope, settings)
        self.calls: list[str] = []

    async def start(self) -> None:
        pass

    @action("Switch a lamp", guests=True)
    async def set_lamp(
        self,
        lamp: Ref[Lamp],
        on: bool,
        effect: Annotated[str, Option("effects")] | None = None,
    ) -> str:
        self.calls.append(f"set_lamp {lamp.id} {on} {effect}")
        return f"{self.id}: {lamp.local_id} {on}"

    @action("Change a lamp's white")
    async def set_white(self, lamp: Ref[Lamp], kelvin: Annotated[int, Range("color_temp")]) -> None:
        self.calls.append(f"set_white {lamp.id} {kelvin}")

    @action("Light a lamp while a door is open", guests=True)
    async def watch_door(self, lamp: Ref[Lamp], door: Ref[Door]) -> None:
        self.calls.append(f"watch_door {lamp.id} {door.id}")

    @action("Unlock a door", confirm=True)
    async def unlock(self, door: Ref[Door]) -> None:
        self.calls.append(f"unlock {door.id}")

    @query("Scan the network")
    async def scan(self, seconds: int = 1) -> list[str]:
        return [self.id, str(seconds)]

    @action("Take too long", timeout=0.01)
    async def slow(self) -> None:
        await asyncio.sleep(1)

    @action("Fail")
    async def fail(self) -> None:
        raise ValueError("bad state")

    @action("Fail on purpose")
    async def missing(self) -> None:
        raise NotFound("no such scene")

    @action("Time out inside")
    async def inner_timeout(self) -> None:
        raise TimeoutError

    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None:
        self.calls.append(f"hello volume {speaker.id} {level}")


class Other(Connection[HelloSettings], Speakers):
    def __init__(self, scope: Scope, settings: HelloSettings) -> None:
        super().__init__(scope, settings)
        self.calls: list[str] = []

    async def start(self) -> None:
        pass

    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None:
        self.calls.append(f"other volume {speaker.id} {level}")


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp, Door])
OTHER = Plugin("other", "Other", Other)


class Shelf(Connection[HelloSettings]):
    """Has speaker entities but does not implement the speakers contract."""

    def __init__(self, scope: Scope, settings: HelloSettings) -> None:
        super().__init__(scope, settings)
        self.calls: list[str] = []

    async def start(self) -> None:
        pass


SHELF = Plugin("shelf", "Shelf", Shelf, types=[Speaker])


class _Scope:
    """Only the connection id: these tests never reach the other members."""

    def __init__(self, connection: str) -> None:
        self._connection = connection

    @property
    def connection(self) -> str:
        return self._connection

    @property
    def locale(self) -> Locale:
        return "en"

    @property
    def log(self) -> logging.Logger:
        return logging.getLogger(self._connection)

    @property
    def http(self) -> httpx.AsyncClient:
        raise NotImplementedError

    @property
    def store(self) -> Store:
        raise NotImplementedError

    @property
    def entities(self) -> Entities:
        raise NotImplementedError

    @property
    def hub(self) -> Hub:
        raise NotImplementedError

    @property
    def clients(self) -> Clients:
        raise NotImplementedError

    @property
    def processes(self) -> Processes:
        raise NotImplementedError

    @property
    def streams(self) -> Streams:
        raise NotImplementedError

    @property
    def routes(self) -> Routes:
        raise NotImplementedError

    def every(
        self, seconds: float, job: Callable[[], Awaitable[None]], *, now: bool = True
    ) -> None:
        raise NotImplementedError

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        raise NotImplementedError

    async def save_settings(self, changes: Mapping[str, object]) -> Settings:
        raise NotImplementedError


@dataclass
class Running:
    id: str
    plugin: Plugin
    instance: Hello | Other | Shelf
    owned: dict[str, Entity] = field(default_factory=dict[str, Entity])

    def entity(self, local_id: str) -> Entity | None:
        return self.owned.get(local_id)

    def add(
        self,
        local_id: str,
        type: type[EntityType],
        *,
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
        ranges: Mapping[str, tuple[int, int]] | None = None,
    ) -> Entity:
        entity = Entity.create(
            self.id,
            self.plugin.id,
            local_id,
            type,
            local_id,
            options=options,
            guests=guests,
            ranges=ranges,
        )
        self.owned[local_id] = entity
        return entity


async def running(connection: str, plugin: Plugin) -> Running:
    instance = plugin.connection(_Scope(connection), HelloSettings())
    assert isinstance(instance, Hello | Other | Shelf)
    await instance.start()
    return Running(connection, plugin, instance)


@pytest.fixture
async def home() -> Running:
    home = await running("home", HELLO)
    home.add(
        "desk",
        Lamp,
        options={"effects": ["Aurora"]},
        guests=True,
        ranges={"color_temp": (2500, 6500)},
    )
    home.add("hall", Lamp)
    home.add("front", Door, guests=True)
    home.add("back", Door)
    home.add("radio", Speaker, guests=True)
    return home


@pytest.fixture
def ops(home: Running) -> Operations:
    ops = Operations()
    ops.attach(home)
    return ops


async def test_a_call_runs_on_the_connection_that_owns_the_entity(
    ops: Operations, home: Running
) -> None:
    cabin = await running("cabin", HELLO)
    cabin.add("desk", Lamp)
    ops.attach(cabin)

    result = await ops.run("hello.set_lamp", {"lamp": "cabin.desk", "on": True}, OWNER)

    assert result == "cabin: desk True"
    assert isinstance(cabin.instance, Hello) and cabin.instance.calls
    assert home.instance.calls == []


async def test_a_contract_call_runs_on_the_plugin_that_owns_the_entity(
    ops: Operations, home: Running
) -> None:
    other = await running("other", OTHER)
    other.add("tower", Speaker)
    ops.attach(other)

    await ops.run("speakers.set_volume", {"speaker": "other.tower", "level": 3}, OWNER)
    await ops.run("speakers.set_volume", {"speaker": "home.radio", "level": 5}, GUEST)

    assert other.instance.calls == ["other volume other.tower 3"]
    assert home.instance.calls == ["hello volume home.radio 5"]


async def test_options_reach_the_method(ops: Operations, home: Running) -> None:
    args: dict[str, JsonValue] = {"lamp": "home.desk", "on": True, "effect": "Aurora"}
    await ops.run("hello.set_lamp", args, GUEST)

    assert home.instance.calls == ["set_lamp home.desk True Aurora"]


def test_validate_parses_and_resolves(ops: Operations, home: Running) -> None:
    call = ops.validate("hello.set_lamp", {"lamp": "home.desk", "on": True})

    assert call.entity == home.owned["desk"]
    lamp = call.kwargs["lamp"]
    assert isinstance(lamp, Ref) and lamp.entity == home.owned["desk"]
    assert (call.kwargs["on"], call.kwargs["effect"]) == (True, None)


async def test_an_unknown_operation_is_not_found(ops: Operations) -> None:
    with pytest.raises(NotFound, match=r"hello\.nope"):
        await ops.run("hello.nope", {}, OWNER)


async def test_a_guest_needs_a_guest_operation(ops: Operations, home: Running) -> None:
    with pytest.raises(PermissionDenied, match="guests"):
        await ops.run("hello.unlock", {"door": "home.front"}, GUEST)
    assert home.instance.calls == []


async def test_a_guest_needs_a_guest_entity(ops: Operations, home: Running) -> None:
    with pytest.raises(PermissionDenied, match=r"home\.hall"):
        await ops.run("hello.set_lamp", {"lamp": "home.hall", "on": True}, GUEST)
    assert home.instance.calls == []


async def test_a_later_ref_reaches_the_method_from_any_connection(
    ops: Operations, home: Running
) -> None:
    cabin = await running("cabin", HELLO)
    cabin.add("porch", Door)
    ops.attach(cabin)

    call = ops.validate("hello.watch_door", {"lamp": "home.desk", "door": "cabin.porch"})
    assert (call.entity, call.connection) == (home.owned["desk"], "home")
    assert call.refs == (cabin.owned["porch"],)
    await ops.run("hello.watch_door", {"lamp": "home.desk", "door": "cabin.porch"}, OWNER)

    assert home.instance.calls == ["watch_door home.desk cabin.porch"]


async def test_a_guest_needs_every_entity_it_names_to_be_a_guest_entity(
    ops: Operations, home: Running
) -> None:
    await ops.run("hello.watch_door", {"lamp": "home.desk", "door": "home.front"}, GUEST)
    with pytest.raises(PermissionDenied, match=r"home\.back"):
        await ops.run("hello.watch_door", {"lamp": "home.desk", "door": "home.back"}, GUEST)

    assert home.instance.calls == ["watch_door home.desk home.front"]


@pytest.mark.parametrize("door", ["home.radio", "home.attic", "nowhere.door"])
async def test_a_later_ref_must_name_an_entity_of_its_type(
    ops: Operations, home: Running, door: str
) -> None:
    with pytest.raises(InvalidArguments, match=door):
        await ops.run("hello.watch_door", {"lamp": "home.desk", "door": door}, OWNER)
    assert home.instance.calls == []


async def test_a_later_ref_of_a_down_connection(ops: Operations) -> None:
    ops.add_connection("cabin", "hello")
    args: dict[str, JsonValue] = {"lamp": "home.desk", "door": "cabin.porch"}

    with pytest.raises(ConnectionUnavailable, match="cabin"):
        await ops.run("hello.watch_door", args, OWNER)
    ops.check("hello.watch_door", args)


async def test_a_confirm_operation_needs_approval(ops: Operations, home: Running) -> None:
    with pytest.raises(ConfirmationRequired):
        await ops.run("hello.unlock", {"door": "home.front"}, OWNER)
    assert home.instance.calls == []

    await ops.run("hello.unlock", {"door": "home.front"}, OWNER, confirmed=True)
    assert home.instance.calls == ["unlock home.front"]


@pytest.mark.parametrize(
    ("args", "error"),
    [
        ({"lamp": "home.desk"}, "on"),
        ({"lamp": "home.desk", "on": "maybe"}, "on"),
        ({"lamp": "home.desk", "on": True, "colour": "red"}, "colour"),
        ({"lamp": "home.attic", "on": True}, "home.attic"),
        ({"lamp": "home.front", "on": True}, "home.front"),
        ({"lamp": "home.radio", "on": True}, "home.radio"),
        ({"lamp": "home.desk", "on": True, "effect": "Disco"}, "Disco"),
    ],
)
async def test_invalid_arguments_are_refused(
    ops: Operations, home: Running, args: dict[str, JsonValue], error: str
) -> None:
    with pytest.raises(InvalidArguments, match=error):
        await ops.run("hello.set_lamp", args, OWNER)
    assert home.instance.calls == []


@pytest.mark.parametrize("kelvin", [2499, 6501])
async def test_a_value_outside_the_entity_s_range_is_refused(
    ops: Operations, home: Running, kelvin: int
) -> None:
    with pytest.raises(InvalidArguments, match=f"kelvin={kelvin}"):
        await ops.run("hello.set_white", {"lamp": "home.desk", "kelvin": kelvin}, OWNER)
    assert home.instance.calls == []


async def test_a_value_inside_the_entity_s_range_passes(ops: Operations, home: Running) -> None:
    for kelvin in (2500, 6500):
        await ops.run("hello.set_white", {"lamp": "home.desk", "kelvin": kelvin}, OWNER)

    assert home.instance.calls == ["set_white home.desk 2500", "set_white home.desk 6500"]


async def test_an_entity_without_the_range_bounds_nothing(ops: Operations, home: Running) -> None:
    await ops.run("hello.set_white", {"lamp": "home.hall", "kelvin": 9000}, OWNER)

    assert home.instance.calls == ["set_white home.hall 9000"]


def test_a_saved_call_on_a_down_connection_passes_its_range(ops: Operations) -> None:
    ops.add_connection("cabin", "hello")

    ops.check("hello.set_white", {"lamp": "cabin.desk", "kelvin": 99999})


async def test_an_entity_of_another_plugin_is_refused(ops: Operations) -> None:
    other = await running("other", OTHER)
    other.add("tower", Speaker)
    ops.attach(other)

    with pytest.raises(InvalidArguments, match=r"other\.tower"):
        await ops.run("hello.set_lamp", {"lamp": "other.tower", "on": True}, OWNER)


async def test_an_entity_of_a_plugin_without_the_contract_is_refused(
    ops: Operations, home: Running
) -> None:
    shelf = await running("shelf", SHELF)
    shelf.add("box", Speaker)
    ops.attach(shelf)

    with pytest.raises(InvalidArguments, match=r"shelf\.box"):
        await ops.run("speakers.set_volume", {"speaker": "shelf.box", "level": 3}, OWNER)
    assert (home.instance.calls, shelf.instance.calls) == ([], [])


async def test_an_entity_of_a_stopped_connection_is_unavailable(ops: Operations) -> None:
    ops.detach("home")

    with pytest.raises(ConnectionUnavailable, match="home"):
        await ops.run("hello.set_lamp", {"lamp": "home.desk", "on": True}, OWNER)


async def test_an_entity_of_a_known_connection_is_unavailable_while_it_is_down(
    ops: Operations,
) -> None:
    ops.add_connection("cabin", "hello")

    with pytest.raises(ConnectionUnavailable, match="cabin"):
        await ops.run("hello.set_lamp", {"lamp": "cabin.desk", "on": True}, OWNER)


@pytest.mark.parametrize("entity", ["nowhere.desk", "desk"])
async def test_an_entity_of_no_connection_is_invalid(ops: Operations, entity: str) -> None:
    with pytest.raises(InvalidArguments, match=entity):
        await ops.run("hello.set_lamp", {"lamp": entity, "on": True}, OWNER)


async def test_an_entity_of_a_removed_connection_is_invalid(ops: Operations) -> None:
    ops.detach("home")
    ops.remove_connection("home")

    with pytest.raises(InvalidArguments, match=r"home\.desk"):
        await ops.run("hello.set_lamp", {"lamp": "home.desk", "on": True}, OWNER)


async def test_an_operation_without_an_entity_takes_its_only_connection(
    ops: Operations,
) -> None:
    assert await ops.run("hello.scan", {"seconds": 2}, OWNER) == ["home", "2"]


async def test_several_connections_need_the_connection_argument(ops: Operations) -> None:
    ops.attach(await running("cabin", HELLO))

    with pytest.raises(InvalidArguments, match="connection"):
        await ops.run("hello.scan", {}, OWNER)
    assert await ops.run("hello.scan", {"connection": "cabin"}, OWNER) == ["cabin", "1"]


@pytest.mark.parametrize("connection", ["cabin", "other"])
async def test_the_connection_argument_must_run_the_plugin(
    ops: Operations, connection: str
) -> None:
    ops.attach(await running("other", OTHER))

    with pytest.raises(ConnectionUnavailable, match=connection):
        await ops.run("hello.scan", {"connection": connection}, OWNER)


async def test_the_connection_argument_is_a_string(ops: Operations) -> None:
    with pytest.raises(InvalidArguments, match="connection"):
        await ops.run("hello.scan", {"connection": 3}, OWNER)


async def test_no_running_connection_is_unavailable(ops: Operations) -> None:
    ops.detach("home")

    with pytest.raises(ConnectionUnavailable, match=r"hello\.scan"):
        await ops.run("hello.scan", {}, OWNER)


async def test_metadata_stays_known_while_a_plugin_is_down(ops: Operations) -> None:
    ops.detach("home")
    other = Operations()
    other.add_plugin(HELLO)

    assert ops.spec("hello.unlock").meta.confirm
    assert other.spec("hello.scan").meta.kind == "query"


async def test_a_slow_operation_times_out(ops: Operations) -> None:
    with pytest.raises(OperationTimeout, match=r"hello\.slow"):
        await ops.run("hello.slow", {}, OWNER)


async def test_a_plugin_error_becomes_operation_failed(
    ops: Operations, caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(OperationFailed, match="bad state"):
        await ops.run("hello.fail", {}, OWNER)
    with pytest.raises(OperationFailed, match="TimeoutError"):
        await ops.run("hello.inner_timeout", {}, OWNER)
    assert "bad state" in caplog.text


async def test_a_shelter_error_passes_through(ops: Operations) -> None:
    with pytest.raises(NotFound, match="no such scene"):
        await ops.run("hello.missing", {}, OWNER)


async def test_a_connection_is_attached_once(ops: Operations, home: Running) -> None:
    with pytest.raises(RuntimeError, match="home"):
        ops.attach(home)


def test_a_plugin_id_is_added_once(ops: Operations) -> None:
    ops.add_plugin(HELLO)
    with pytest.raises(PluginContractError, match="hello"):
        ops.add_plugin(Plugin("hello", "Hello again", Hello, types=[Lamp, Door]))


# -- kernel operations --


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


async def test_a_kernel_operation_runs_for_an_owner_in_the_same_registry() -> None:
    ops = Operations()
    desk = Desk()
    ops.add_kernel("connections", desk)

    assert await ops.run("connections.rename", {"name": "home"}, OWNER) == "home"
    assert desk.calls == ["home"]
    assert ops.spec("connections.rename").meta.agent is False
    with pytest.raises(PermissionDenied):
        await ops.run("connections.rename", {"name": "x"}, GUEST)


async def test_a_kernel_operation_takes_no_implicit_connection() -> None:
    ops = Operations()
    ops.add_kernel("connections", Desk())

    with pytest.raises(InvalidArguments, match="connection"):
        ops.validate("connections.rename", {"name": "x", "connection": "home"})


@pytest.mark.parametrize("handlers", [Chatty(), Open()], ids=["agent tool", "guests"])
def test_a_kernel_operation_is_owner_only_and_hidden_from_the_agent(handlers: object) -> None:
    with pytest.raises(RuntimeError, match="owner-only"):
        Operations().add_kernel("clients", handlers)


def test_a_kernel_namespace_is_refused_to_a_plugin_and_unknown_ones_to_the_kernel() -> None:
    ops = Operations()
    with pytest.raises(PluginContractError, match="pairing"):
        ops.add_plugin(Plugin("pairing", "Pairing", Hello, types=[Lamp, Door]))
    with pytest.raises(RuntimeError, match="hello"):
        ops.add_kernel("hello", Desk())


async def test_a_value_the_entity_does_not_offer_gives_an_issue_at_its_parameter(
    ops: Operations,
) -> None:
    with pytest.raises(InvalidArguments) as refused:
        await ops.run("hello.set_lamp", {"lamp": "home.desk", "on": True, "effect": "Disco"}, OWNER)

    assert str(refused.value) == "hello.set_lamp: effect='Disco' is not offered by home.desk"
    assert refused.value.issues == (
        Issue(
            loc=("effect",),
            type="not_offered",
            message="'Disco' is not offered by home.desk",
            ctx={"entity": "home.desk", "offered": ["Aurora"]},
        ),
    )


@pytest.mark.parametrize(
    ("kelvin", "type", "message", "ctx"),
    [
        (2499, "greater_than_equal", "Input should be greater than or equal to 2500", {"ge": 2500}),
        (6501, "less_than_equal", "Input should be less than or equal to 6500", {"le": 6500}),
    ],
)
async def test_a_value_outside_the_entity_s_range_gives_an_issue_at_its_parameter(
    ops: Operations, kelvin: int, type: str, message: str, ctx: dict[str, JsonValue]
) -> None:
    with pytest.raises(InvalidArguments) as refused:
        await ops.run("hello.set_white", {"lamp": "home.desk", "kelvin": kelvin}, OWNER)

    outside = f"kelvin={kelvin} is outside 2500 to 6500 for home.desk"
    assert str(refused.value) == f"hello.set_white: {outside}"
    assert refused.value.issues == (Issue(loc=("kelvin",), type=type, message=message, ctx=ctx),)
