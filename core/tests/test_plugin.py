import logging
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Coroutine, Iterable, Mapping

import httpx
import pytest
from pydantic import BaseModel, JsonValue
from shelter_core import (
    Clients,
    Connection,
    Contract,
    Entity,
    EntityHandle,
    EntityType,
    Hub,
    InvalidArguments,
    Locale,
    Plugin,
    PluginContractError,
    Processes,
    Ref,
    Routes,
    Settings,
    Store,
    Streams,
    action,
    query,
)
from shelter_core.contract import default


class Speaker(EntityType, contract=True):
    volume: int


class Speakers(Contract, namespace="speakers", entity_type=Speaker):
    @action("Set a speaker's volume", guests=True, timeout=20)
    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...

    async def ping(self, speaker: Ref[Speaker]) -> bool:
        """Hub-only: called in-process, never an operation."""
        return True


class Lamp(EntityType):
    on: bool


class Firmware(BaseModel):
    version: str


class BoxSettings(Settings):
    host: str = "box.local"


class Box(Connection[BoxSettings], Speakers):
    async def start(self) -> None:
        self.entities.add("kitchen", Speaker, "Kitchen")

    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None:
        self.entities[speaker.local_id].update(volume=level)

    @action("Turn a lamp on or off")
    async def switch(self, lamp: Ref[Lamp], on: bool) -> None: ...

    @query("Firmware version")
    async def firmware(self) -> Firmware:
        return Firmware(version="1.0")


def box_plugin(**kwargs: object) -> Plugin:
    return Plugin("box", "Box", Box, types=[Lamp], **kwargs)  # type: ignore[arg-type]


class TestOperations:
    def test_ids_are_per_plugin_and_contract(self) -> None:
        assert sorted(box_plugin().operations) == [
            "box.firmware",
            "box.switch",
            "speakers.set_volume",
        ]

    def test_contract_operation_takes_the_contract_metadata(self) -> None:
        spec = box_plugin().operations["speakers.set_volume"]
        assert (spec.meta.guests, spec.meta.timeout, spec.method) == (True, 20, "set_volume")
        assert spec.entity_type is Speaker

    def test_hub_only_methods_are_not_operations(self) -> None:
        assert not any(spec.method == "ping" for spec in box_plugin().operations.values())

    def test_unimplemented_contract_operation_is_refused(self) -> None:
        class Lazy(Connection[Settings], Speakers):
            async def start(self) -> None: ...

        with pytest.raises(PluginContractError, match="set_volume"):
            Plugin("lazy", "Lazy", Lazy)

    async def test_contract_operation_with_a_default_may_be_left_out(self) -> None:
        class Dimmers(Contract, namespace="dimmers", entity_type=Speaker):
            @default
            @action("Dim a speaker's light")
            async def dim(self, speaker: Ref[Speaker]) -> None:
                raise InvalidArguments(f"{speaker.id} has no light")

        class Plain(Connection[Settings], Dimmers):
            async def start(self) -> None: ...

        assert "dimmers.dim" in Plugin("plain", "Plain", Plain).operations
        kitchen = Ref[Speaker](Entity.create("plain", "plain", "kitchen", Speaker, "Kitchen"))
        with pytest.raises(InvalidArguments, match="has no light"):
            await Plain.__new__(Plain).dim(kitchen)

    def test_default_on_a_hub_only_method_is_refused(self) -> None:
        with pytest.raises(PluginContractError, match="needs an operation"):

            class Odd(Contract, namespace="odd", entity_type=Speaker):  # pyright: ignore[reportUnusedClass]
                @default
                async def ping(self, speaker: Ref[Speaker]) -> bool:
                    return True

    def test_redeclared_contract_operation_is_refused(self) -> None:
        class Loud(Connection[Settings], Speakers):
            async def start(self) -> None: ...

            @action("Louder", guests=False)
            async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...

        with pytest.raises(PluginContractError, match="set_volume"):
            Plugin("loud", "Loud", Loud)

    def test_contracts_sharing_a_method_are_refused(self) -> None:
        class Mixers(Contract, namespace="mixers", entity_type=Speaker):
            @action("Set a mixer's volume")
            async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...

        class Both(Connection[Settings], Speakers, Mixers):
            async def start(self) -> None: ...

            async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...

        with pytest.raises(PluginContractError, match="both declare set_volume"):
            Plugin("both", "Both", Both)

    def test_connection_member_is_not_an_operation(self) -> None:
        class Odd(Connection[Settings]):
            async def start(self) -> None: ...

            @action("Stop")
            async def stop(self) -> None: ...

        with pytest.raises(PluginContractError, match="Connection member"):
            Plugin("odd", "Odd", Odd)

    def test_override_of_an_own_operation_keeps_its_decorator(self) -> None:
        class Quiet(Box):
            async def switch(self, lamp: Ref[Lamp], on: bool, fade: int = 0) -> None: ...

        with pytest.raises(PluginContractError, match="switch"):
            Plugin("quiet", "Quiet", Quiet, types=[Lamp])

    def test_own_operation_overridden_with_its_decorator(self) -> None:
        class Fading(Box):
            @action("Turn a lamp on or off, with a fade")
            async def switch(self, lamp: Ref[Lamp], on: bool, fade: int = 0) -> None: ...

        spec = Plugin("fading", "Fading", Fading, types=[Lamp]).operations["fading.switch"]
        assert spec.params == ("lamp", "on", "fade")
        assert spec.meta.description == "Turn a lamp on or off, with a fade"

    def test_own_entity_type_must_be_listed(self) -> None:
        with pytest.raises(PluginContractError, match="lamp"):
            Plugin("box", "Box", Box)

    def test_plugin_id_must_not_be_a_contract_namespace(self) -> None:
        with pytest.raises(PluginContractError, match="namespace"):
            Plugin("speakers", "Speakers", Box, types=[Lamp])


class TestPlugin:
    def test_settings_type_comes_from_the_connection(self) -> None:
        assert box_plugin().settings is BoxSettings

    def test_defaults(self) -> None:
        plugin = box_plugin()
        assert (plugin.single, plugin.start_timeout, plugin.guidance) == (False, 30.0, "")

    @pytest.mark.parametrize("plugin_id", ["", "Box", "my-box", "1box", "a.b"])
    def test_bad_id_is_refused(self, plugin_id: str) -> None:
        with pytest.raises(PluginContractError):
            Plugin(plugin_id, "Box", Box, types=[Lamp])

    def test_start_timeout_must_be_positive(self) -> None:
        with pytest.raises(PluginContractError):
            box_plugin(start_timeout=0)

    def test_namespace_is_checked(self) -> None:
        with pytest.raises(PluginContractError):

            class Bad(Contract, namespace="Bad.Space", entity_type=Speaker):  # pyright: ignore[reportUnusedClass]
                pass

    def test_contract_needs_namespace_and_entity_type(self) -> None:
        with pytest.raises(PluginContractError, match="both"):

            class Half(Contract, namespace="half"):  # pyright: ignore[reportUnusedClass]
                pass

    def test_contract_type_must_be_a_contract_type(self) -> None:
        with pytest.raises(PluginContractError, match="lamp"):

            class Lamps(Contract, namespace="lamps", entity_type=Lamp):  # pyright: ignore[reportUnusedClass]
                @action("Switch")
                async def switch(self, lamp: Ref[Lamp], on: bool) -> None: ...

    def test_contract_operation_must_target_its_type(self) -> None:
        class Radio(EntityType, contract=True):
            station: str

        with pytest.raises(PluginContractError, match="radio"):

            class Mixed(Contract, namespace="mixed", entity_type=Speaker):  # pyright: ignore[reportUnusedClass]
                @action("Tune")
                async def tune(self, radio: Ref[Radio], station: str) -> None: ...

    def test_abstract_connection_is_refused(self) -> None:
        class Account(ABC):
            @abstractmethod
            async def login(self) -> None: ...

        class Half(Connection[Settings], Account):
            async def start(self) -> None: ...

        with pytest.raises(PluginContractError, match="login"):
            Plugin("half", "Half", Half)


class StubScope:
    """The kernel side of a connection, at its boundary."""

    def __init__(self, entities: "StubEntities") -> None:
        self.connection = "box"
        self.locale: Locale = "el"
        self.log = logging.getLogger("test.box")
        # Only its identity is checked; the transport keeps it off the network.
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(500)))
        self.store: Store = MemoryStore()
        self.entities = entities
        self.saved: list[Mapping[str, object]] = []
        self.jobs: list[tuple[float, Callable[[], Awaitable[None]], bool]] = []
        self.spawned: list[Coroutine[object, object, None]] = []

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
        self.jobs.append((seconds, job, now))

    def spawn(self, coro: Coroutine[object, object, None]) -> None:
        self.spawned.append(coro)

    async def save_settings(self, changes: Mapping[str, object]) -> Settings:
        self.saved.append(changes)
        return BoxSettings.model_validate(dict(changes))


class MemoryStore:
    def __init__(self) -> None:
        self.data: dict[str, JsonValue] = {}

    async def get(self, key: str) -> JsonValue:
        return self.data.get(key)

    async def set(self, key: str, value: JsonValue) -> None:
        self.data[key] = value

    async def delete(self, key: str) -> None:
        self.data.pop(key, None)


class StubHandle[T: EntityType]:
    def __init__(self, entity: Entity) -> None:
        self.entity = entity
        self.changes: list[dict[str, object]] = []

    def set(self, value: T) -> None: ...

    def update(self, **changes: object) -> None:
        self.changes.append(changes)

    def offline(self) -> None: ...


class StubEntities:
    def __init__(self) -> None:
        self.handles: dict[str, StubHandle[EntityType]] = {}

    def add[T: EntityType](
        self,
        local_id: str,
        type: type[T],
        name: str,
        *,
        capabilities: Iterable[str] = (),
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
        ranges: Mapping[str, tuple[int, int]] | None = None,
    ) -> EntityHandle[T]:
        entity = Entity.create(
            "box", "box", local_id, type, name, capabilities, options, guests, ranges
        )
        handle = StubHandle[T](entity)
        self.handles[local_id] = handle  # type: ignore[assignment]
        return handle

    def __getitem__(self, local_id: str) -> EntityHandle[EntityType]:
        return self.handles[local_id]

    def remove(self, local_id: str) -> None:
        del self.handles[local_id]


def new_box() -> tuple[Box, StubScope]:
    scope = StubScope(StubEntities())
    return Box(scope, BoxSettings()), scope


class TestConnection:
    async def test_members_come_from_the_scope(self) -> None:
        box, scope = new_box()
        assert (box.id, box.settings.host, box.log.name) == ("box", "box.local", "test.box")
        assert box.locale == "el"
        assert box.http is scope.http and box.store is scope.store

    async def test_background_work_and_settings_go_to_the_scope(self) -> None:
        box, scope = new_box()

        async def job() -> None: ...

        box.every(15, job)
        box.every(60, job, now=False)
        await box.save_settings(host="10.0.0.2")
        coro = job()
        box.spawn(coro)
        coro.close()
        assert scope.jobs == [(15, job, True), (60, job, False)]
        assert scope.saved == [{"host": "10.0.0.2"}]
        assert box.settings.host == "10.0.0.2"

    async def test_health_and_stop_default_to_nothing(self) -> None:
        box, _ = new_box()
        assert await box.health() is None
        await box.stop()

    async def test_entities_come_from_the_scope(self) -> None:
        box, scope = new_box()
        await box.start()
        await box.set_volume(Ref(box.entities["kitchen"].entity), 30)
        assert scope.entities.handles["kitchen"].changes == [{"volume": 30}]
