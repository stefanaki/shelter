from abc import ABC, abstractmethod
from typing import Annotated

import pytest
from pydantic import BaseModel, ConfigDict, Field
from shelter_core import (
    Connection,
    Entity,
    InvalidArguments,
    OpenUrl,
    Percent,
    Plugin,
    PluginContractError,
    Settings,
    State,
    action,
    connection_operations,
    entity_operations,
    query,
)
from shelter_core.forms import Suggest, Suggestion, SuggestRequest


class SpeakerState(State):
    volume: int


class Speaker(Entity[SpeakerState], package="audio"):
    """An interface: its abstract operations must be implemented, its optional ones may be."""

    @action("Set a speaker's volume", guests=True, timeout=20)
    @abstractmethod
    async def set_volume(self, level: int) -> None: ...

    @action("Mute a speaker")
    async def mute(self, on: bool) -> None:
        raise InvalidArguments(f"{self.name} cannot mute")

    async def ping(self) -> bool:
        return True


class BoxSpeaker(Speaker, package="box"):
    async def set_volume(self, level: int) -> None:
        self.update(volume=level)


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="box"):
    @action("Turn a lamp on or off")
    async def switch(self, on: bool) -> None: ...


class Firmware(BaseModel):
    version: str


class BoxSettings(Settings):
    host: str = "box.local"


class Box(Connection[BoxSettings]):
    async def start(self) -> None: ...

    @query("Firmware version")
    async def firmware(self) -> Firmware:
        return Firmware(version="1.0")

    @action("Connect your account", setup=True)
    async def connect(self) -> None: ...

    async def reconnect(self) -> None: ...


def box_plugin() -> Plugin:
    return Plugin("box", "Box", Box, types=[BoxSpeaker, Lamp])


class TestEntityOperations:
    def test_an_entity_class_has_its_own_operations(self) -> None:
        spec = entity_operations(Lamp)["box.lamp.switch"]
        assert (spec.target, spec.method, spec.params) == (Lamp, "switch", ("on",))

    def test_an_interface_has_its_operations_abstract_ones_too(self) -> None:
        assert sorted(entity_operations(Speaker)) == [
            "audio.speaker.mute",
            "audio.speaker.set_volume",
        ]

    def test_an_implementation_takes_the_interface_id_and_metadata(self) -> None:
        spec = entity_operations(BoxSpeaker)["audio.speaker.set_volume"]
        assert (spec.target, spec.meta.guests, spec.meta.timeout) == (Speaker, True, 20)
        assert sorted(entity_operations(BoxSpeaker)) == sorted(entity_operations(Speaker))

    def test_an_undecorated_method_has_no_spec(self) -> None:
        assert not any(spec.method == "ping" for spec in entity_operations(BoxSpeaker).values())

    async def test_an_optional_operation_left_out_runs_its_body(self) -> None:
        speaker = BoxSpeaker("kitchen", name="Kitchen")
        with pytest.raises(InvalidArguments, match="Kitchen cannot mute"):
            await speaker.mute(True)

    def test_an_operation_declared_again_is_refused(self) -> None:
        class Loud(Speaker, package="box"):
            @action("Louder", guests=False)
            async def set_volume(self, level: int) -> None: ...

        with pytest.raises(
            PluginContractError,
            match=r"set_volume: Speaker declares it; implement it without a decorator",
        ):
            entity_operations(Loud)

    def test_two_interfaces_that_declare_one_method_are_refused(self) -> None:
        class Mixer(Entity[SpeakerState], package="audio"):
            @action("Set a mixer's volume")
            @abstractmethod
            async def set_volume(self, level: int) -> None: ...

        class Both(Speaker, Mixer, package="box"):
            async def set_volume(self, level: int) -> None: ...

        with pytest.raises(PluginContractError, match="Speaker and Mixer both declare set_volume"):
            entity_operations(Both)

    def test_an_entity_member_is_not_an_operation(self) -> None:
        class Odd(Entity[LampState], package="box"):
            @action("Mark it offline")
            async def offline(self) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]

        with pytest.raises(PluginContractError, match="a member of Entity"):
            entity_operations(Odd)

    def test_a_setup_action_belongs_to_a_connection(self) -> None:
        class Odd(Entity[LampState], package="box"):
            @action("Pair", setup=True)
            async def pair(self) -> None: ...

        with pytest.raises(PluginContractError, match="setup"):
            entity_operations(Odd)


class PlugState(State):
    on: bool
    brightness: Percent | None = None


class Kasa[S: State](Entity[S], helper=True):
    """Code that Kasa's types share; not a type itself."""

    @action("Rename a device")
    async def rename(self, name: str) -> None: ...


class Plug(Kasa[PlugState], package="box"):
    pass


class Strip(Kasa[PlugState], package="box"):
    pass


class Socket(Plug, package="box"):
    pass


class LampBase(Entity[LampState], helper=True):
    pass


class Dimmable:
    """A mixin that is not an entity class."""

    @action("Dim it")
    async def dim(self, level: Percent) -> None: ...


class DimPlug(Plug, Dimmable, package="box"):
    pass


class TestHelpers:
    def test_a_helper_is_not_a_type(self) -> None:
        assert (Plug.types, Socket.types) == (("box.plug",), ("box.socket", "box.plug"))

    def test_its_operations_take_the_id_of_each_type_below_it(self) -> None:
        plug, strip = entity_operations(Plug), entity_operations(Strip)
        assert (list(plug), list(strip)) == (["box.plug.rename"], ["box.strip.rename"])
        assert (plug["box.plug.rename"].target, strip["box.strip.rename"].target) == (Plug, Strip)

    def test_a_subclass_keeps_the_id_of_the_type_that_brought_it(self) -> None:
        assert list(entity_operations(Socket)) == ["box.plug.rename"]

    def test_a_mixin_is_a_helper(self) -> None:
        assert sorted(entity_operations(DimPlug)) == ["box.dim_plug.dim", "box.plug.rename"]

    def test_a_type_that_reaches_a_helper_through_two_types_is_refused(self) -> None:
        class PlugStrip(Plug, Strip, package="box"):
            pass

        with pytest.raises(
            PluginContractError, match=r"Plug and Strip each bring the operations of Kasa"
        ):
            entity_operations(PlugStrip)

    def test_a_helper_takes_no_type_id(self) -> None:
        for keywords in ({"package": "box"}, {"type_name": "kasa"}):
            with pytest.raises(PluginContractError, match="a helper has no type id"):

                class Named(Entity[PlugState], helper=True, **keywords):  # pyright: ignore[reportUnusedClass]
                    pass

    def test_a_helper_is_never_an_entity(self) -> None:
        with pytest.raises(PluginContractError, match="helper"):
            LampBase("desk", name="Desk")

    def test_a_helper_is_not_one_of_a_plugin_types(self) -> None:
        with pytest.raises(PluginContractError, match="LampBase is a helper"):
            Plugin("box", "Box", Box, types=[LampBase])


class TestConnectionOperations:
    def test_ids_are_the_plugin_and_the_method(self) -> None:
        specs = connection_operations(Box, "box")
        assert sorted(specs) == ["box.connect", "box.firmware"]
        assert specs["box.firmware"].target is None

    def test_a_setup_action(self) -> None:
        meta = connection_operations(Box, "box")["box.connect"].meta
        assert (meta.setup, meta.agent) == (True, False)

    def test_a_setup_action_returns_a_url_to_open_or_nothing(self) -> None:
        class Login(Box):
            @action("Log in", setup=True)
            async def log_in(self) -> OpenUrl | None:
                return None

        assert "login.log_in" in connection_operations(Login, "login")

    def test_a_setup_action_with_another_result_is_refused(self) -> None:
        class Odd(Box):
            @action("Count the devices", setup=True)
            async def count(self) -> int:
                return 1

        with pytest.raises(PluginContractError, match="OpenUrl or None"):
            connection_operations(Odd, "odd")

    def test_a_setup_action_takes_no_required_argument(self) -> None:
        class Odd(Box):
            @action("Pair", setup=True)
            async def pair(self, code: str, quick: bool = False) -> None: ...

        with pytest.raises(PluginContractError, match="'code'"):
            connection_operations(Odd, "odd")

    def test_a_setup_action_with_optional_arguments_is_a_button(self) -> None:
        class Fine(Box):
            @action("Pair", setup=True)
            async def pair(self, quick: bool = False) -> None: ...

        assert "fine.pair" in connection_operations(Fine, "fine")

    def test_a_subclass_inherits_them(self) -> None:
        class Newer(Box):
            async def firmware(self) -> Firmware:
                return Firmware(version="2.0")

        assert sorted(connection_operations(Newer, "newer")) == ["newer.connect", "newer.firmware"]

    def test_an_operation_declared_again_is_refused(self) -> None:
        class Newer(Box):
            @query("Firmware version, again")
            async def firmware(self) -> Firmware: ...

        with pytest.raises(PluginContractError, match="firmware"):
            connection_operations(Newer, "newer")


class TestPlugin:
    def test_the_catalog_holds_the_connection_and_every_type(self) -> None:
        assert sorted(box_plugin().operations) == [
            "audio.speaker.mute",
            "audio.speaker.set_volume",
            "box.connect",
            "box.firmware",
            "box.lamp.switch",
        ]

    def test_types_that_share_an_interface_share_its_operations(self) -> None:
        class OtherSpeaker(Speaker, package="box"):
            async def set_volume(self, level: int) -> None: ...

        plugin = Plugin("box", "Box", Box, types=[BoxSpeaker, OtherSpeaker])
        assert sorted(plugin.operations) == [
            "audio.speaker.mute",
            "audio.speaker.set_volume",
            "box.connect",
            "box.firmware",
        ]

    def test_a_type_that_leaves_out_an_abstract_operation_is_refused(self) -> None:
        class Lazy(Speaker, package="box"):
            pass

        with pytest.raises(PluginContractError, match="Lazy does not implement set_volume"):
            Plugin("box", "Box", Box, types=[Lazy])

    def test_an_interface_is_not_one_of_its_types(self) -> None:
        with pytest.raises(PluginContractError, match="set_volume"):
            Plugin("box", "Box", Box, types=[Speaker])

    def test_two_types_with_one_id_are_refused(self) -> None:
        class Other(Entity[LampState], package="box", type_name="lamp"):
            pass

        with pytest.raises(PluginContractError, match=r"box\.lamp"):
            Plugin("box", "Box", Box, types=[Lamp, Other])

    def test_settings_type_comes_from_the_connection(self) -> None:
        assert box_plugin().settings is BoxSettings

    def test_defaults(self) -> None:
        plugin = box_plugin()
        assert (plugin.start_timeout, plugin.guidance, plugin.suggest) == (30.0, "", {})
        assert plugin.models == ()

    def test_models_are_kept_in_order(self) -> None:
        class Message(BaseModel):
            text: str

        class Receipt(BaseModel):
            at: float

        plugin = Plugin("box", "Box", Box, models=[Message, Receipt])
        assert plugin.models == (Message, Receipt)

    def test_two_models_with_one_name_are_refused(self) -> None:
        def message() -> type[BaseModel]:
            class Message(BaseModel):
                text: str

            return Message

        with pytest.raises(PluginContractError, match="Message"):
            Plugin("box", "Box", Box, models=[message(), message()])

    @pytest.mark.parametrize("plugin_id", ["", "Box", "my-box", "1box", "a.b"])
    def test_bad_id_is_refused(self, plugin_id: str) -> None:
        with pytest.raises(PluginContractError):
            Plugin(plugin_id, "Box", Box)

    def test_start_timeout_must_be_positive(self) -> None:
        with pytest.raises(PluginContractError):
            Plugin("box", "Box", Box, start_timeout=0)

    def test_abstract_connection_is_refused(self) -> None:
        class Account(ABC):
            @abstractmethod
            async def login(self) -> None: ...

        class Half(Connection[Settings], Account):
            pass

        with pytest.raises(PluginContractError, match="login"):
            Plugin("half", "Half", Half)


class Output(BaseModel):
    sink: Annotated[str, Suggest("sinks")] | None = None
    address: Annotated[str | None, Suggest("devices")] = None


class Outputs(Settings):
    outputs: list[Output] = Field(default_factory=list[Output])
    camera: Annotated[str, Suggest("cameras")] = ""


class Speakers(Connection[Outputs]):
    async def start(self) -> None: ...


class Opaque:
    """A type pydantic writes no JSON Schema for."""


class Wiring(Settings):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    socket: Opaque | None = None
    sink: Annotated[str, Suggest("sinks")] = ""


class Wired(Connection[Wiring]):
    async def start(self) -> None: ...


async def nothing(request: SuggestRequest) -> list[Suggestion]:
    return []


class TestSuggest:
    def test_a_plugin_has_a_source_for_each_suggest_marker_nested_ones_too(self) -> None:
        sources = {"sinks": nothing, "devices": nothing, "cameras": nothing}
        assert Plugin("speakers", "Speakers", Speakers, suggest=sources).suggest == sources

    def test_settings_without_a_json_schema_skip_the_marker_check(self) -> None:
        assert Plugin("wired", "Wired", Wired).suggest == {}

    def test_a_suggest_marker_without_its_source_is_refused(self) -> None:
        with pytest.raises(PluginContractError, match="no suggest source devices, sinks"):
            Plugin("speakers", "Speakers", Speakers, suggest={"cameras": nothing})

    def test_a_source_that_no_marker_names_is_refused(self) -> None:
        sources = {"sinks": nothing, "devices": nothing, "cameras": nothing, "players": nothing}
        with pytest.raises(PluginContractError, match="no Suggest marker names players"):
            Plugin("speakers", "Speakers", Speakers, suggest=sources)
