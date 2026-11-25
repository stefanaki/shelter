from collections.abc import Awaitable, Callable
from typing import Annotated

import pytest
from pydantic import BaseModel, Field, JsonValue, ValidationError
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    Caller,
    Color,
    Entity,
    OneOf,
    OperationMeta,
    OperationSpec,
    PluginContractError,
    Range,
    State,
    Value,
    Within,
    action,
    query,
)
from shelter_core.operations import operation_meta
from shelter_core.specs import read_operation


class LightState(State):
    on: bool
    color_temp: int | None = None
    color_temp_range: Range | None = None
    effects: list[str] = Field(default_factory=list[str])
    effects_known: bool = False


class Light(Entity[LightState], package="tapo"):
    @action("Change a light", guests=True)
    async def set(
        self,
        on: bool | None = None,
        effect: Annotated[str, OneOf("effects")] | None = None,
        color_temp: Annotated[int, Within("color_temp_range")] | None = None,
    ) -> None: ...

    @action("Follow another light")
    async def follow(self, leader: "Light", fade: int = 0) -> None: ...


class App(Value):
    id: str
    name: str


class Unnamed(Value):
    name: str


class TvState(State):
    apps: tuple[App, ...] = ()
    unnamed: tuple[Unnamed, ...] = ()


class Tv(Entity[TvState], package="box"):
    @action("Open an app")
    async def open(self, app: Annotated[str, OneOf("apps")]) -> None: ...


class PlayerState(State):
    playing: bool


class Player(Entity[PlayerState], package="media"):
    pass


class Helper(Entity[LightState], helper=True):
    pass


class Usage(BaseModel):
    cores: float


@query("CPU use", timeout=30)
async def cpu(hours: int = 6) -> Usage: ...


META = OperationMeta(kind="action", description="x")


def spec_of(
    fn: Callable[..., Awaitable[object]],
    op_id: str = "tapo.light.op",
    target: type[Entity[State]] | None = Light,
) -> OperationSpec:
    meta = operation_meta(fn)
    assert meta is not None
    return read_operation(op_id, fn, meta, target)


def properties(schema: dict[str, JsonValue]) -> dict[str, JsonValue]:
    found = schema["properties"]
    assert isinstance(found, dict)
    return found


def state(
    effects: list[str] | None = None, low: int | None = None, high: int | None = None
) -> LightState:
    span = Range(min=low, max=high) if low is not None and high is not None else None
    return LightState(on=True, effects=effects or [], color_temp_range=span)


class TestMetadata:
    def test_action_defaults(self) -> None:
        meta = operation_meta(Light.set)
        assert meta is not None
        assert (meta.kind, meta.agent, meta.ui, meta.confirm, meta.timeout, meta.setup) == (
            "action", True, True, False, 10.0, False,
        )  # fmt: skip
        assert meta.guests is True

    def test_query_is_not_an_agent_tool_by_default(self) -> None:
        meta = operation_meta(cpu)
        assert meta is not None
        assert (meta.kind, meta.agent, meta.timeout, meta.guests) == ("query", False, 30, False)

    def test_query_can_be_an_agent_tool(self) -> None:
        @query("x", agent=True)
        async def q() -> None: ...

        meta = operation_meta(q)
        assert meta is not None and meta.agent

    def test_a_setup_action_is_no_agent_tool(self) -> None:
        @action("Connect your account", setup=True)
        async def connect() -> None: ...

        meta = operation_meta(connect)
        assert meta is not None
        assert (meta.setup, meta.agent) == (True, False)

    def test_a_setup_action_is_no_automation_step(self) -> None:
        @action("Connect your account", setup=True)
        async def connect() -> None: ...

        meta = operation_meta(connect)
        assert meta is not None and not meta.ui
        with pytest.raises(PluginContractError, match="automation step"):
            action("x", setup=True, ui=True)

    def test_a_setup_action_is_owner_only(self) -> None:
        with pytest.raises(PluginContractError, match="owner-only"):
            action("x", setup=True, guests=True)

    def test_a_setup_action_asks_no_confirmation(self) -> None:
        with pytest.raises(PluginContractError, match="confirm"):
            action("x", setup=True, confirm=True)

    def test_a_setup_action_cannot_be_an_agent_tool(self) -> None:
        with pytest.raises(PluginContractError, match="agent"):
            action("x", setup=True, agent=True)

    def test_plain_function_has_none(self) -> None:
        async def plain() -> None: ...

        assert operation_meta(plain) is None

    def test_timeout_must_be_positive(self) -> None:
        with pytest.raises(PluginContractError):
            action("x", timeout=0)

    def test_decorator_keeps_the_function(self) -> None:
        async def f() -> None: ...

        assert action("x")(f) is f


class TestSignature:
    def test_unknown_argument_is_refused(self) -> None:
        with pytest.raises(ValidationError):
            spec_of(cpu).args.model_validate({"hours": 1, "days": 2})

    def test_argument_is_validated(self) -> None:
        with pytest.raises(ValidationError):
            spec_of(cpu).args.model_validate({"hours": "many"})

    def test_parameters_keep_their_order(self) -> None:
        assert spec_of(Light.set).params == ("on", "effect", "color_temp")

    def test_self_is_skipped_and_the_method_named(self) -> None:
        spec = spec_of(Light.set)
        assert (spec.id, spec.method, spec.meta.description) == (
            "tapo.light.op",
            "set",
            "Change a light",
        )

    def test_the_target_is_the_entity_class(self) -> None:
        assert spec_of(Light.set).target is Light
        assert spec_of(cpu, "k8s.cpu", None).target is None

    def test_a_color_is_hex_rrggbb(self) -> None:
        async def paint(color: Color) -> None: ...

        args = read_operation("x.paint", paint, META).args
        assert args.model_validate({"color": "#00c7Be"}).model_dump() == {"color": "#00c7Be"}
        for wrong in ("00c7be", "#0c7", "#00c7bz", "blue"):
            with pytest.raises(ValidationError):
                args.model_validate({"color": wrong})

    def test_unsupported_type_is_a_contract_error(self) -> None:
        class Opaque:
            pass

        async def odd(thing: Opaque) -> None: ...

        with pytest.raises(PluginContractError, match="unsupported"):
            read_operation("x.odd", odd, META)

    def test_variadic_parameters_are_refused(self) -> None:
        async def var(*names: str) -> None: ...

        with pytest.raises(PluginContractError, match="args"):
            read_operation("x.var", var, META)

    def test_a_parameter_named_target_is_refused(self) -> None:
        async def aim(target: str) -> None: ...

        with pytest.raises(PluginContractError, match="target"):
            read_operation("x.aim", aim, META)

    def test_untyped_parameter_is_refused(self) -> None:
        async def untyped(hours) -> None: ...  # pyright: ignore[reportMissingParameterType, reportUnknownParameterType]

        with pytest.raises(PluginContractError, match="type"):
            read_operation("x.untyped", untyped, META)  # pyright: ignore[reportUnknownArgumentType]

    def test_an_unresolvable_hint_is_refused(self) -> None:
        async def lost(thing: "Missing") -> None: ...  # noqa: F821  # pyright: ignore[reportUndefinedVariable, reportUnknownParameterType]

        with pytest.raises(PluginContractError, match="type hints"):
            read_operation("x.lost", lost, META)  # pyright: ignore[reportUnknownArgumentType]


class TestResult:
    def test_the_result_type_comes_from_the_return_annotation(self) -> None:
        result = spec_of(cpu, "k8s.cpu", None).result
        assert result.dump_python(Usage(cores=1.5), mode="json") == {"cores": 1.5}
        assert result.json_schema()["title"] == "Usage"

    def test_none_is_a_result(self) -> None:
        assert spec_of(Light.set).result.json_schema() == {"type": "null"}

    def test_a_missing_return_type_is_refused(self) -> None:
        async def bare(hours: int):
            return None

        with pytest.raises(PluginContractError, match="return type"):
            read_operation("x.bare", bare, META)

    def test_an_unsupported_return_type_is_refused(self) -> None:
        class Opaque:
            pass

        async def odd() -> Opaque: ...

        with pytest.raises(PluginContractError, match="unsupported"):
            read_operation("x.odd", odd, META)


class TestEntityParameter:
    def test_an_entity_class_parameter_is_sent_as_its_id(self) -> None:
        spec = spec_of(Light.follow)
        assert spec.entities == {"leader": Light}
        args = spec.args.model_validate({"leader": "tapo_home.hall"})
        assert args.model_dump() == {"leader": "tapo_home.hall", "fade": 0}

    def test_its_schema_names_the_entity_type(self) -> None:
        assert properties(spec_of(Light.follow).json_schema())["leader"] == {
            "description": "Entity id",
            "title": "Leader",
            "type": "string",
            "x-shelter-entity": "tapo.light",
        }

    def test_an_interface_is_an_entity_class(self) -> None:
        async def play_on(player: Player) -> None: ...

        assert read_operation("x.play_on", play_on, META).entities == {"player": Player}

    def test_an_optional_entity_is_refused(self) -> None:
        async def maybe(light: Light | None = None) -> None: ...

        with pytest.raises(PluginContractError, match="whole type"):
            read_operation("x.maybe", maybe, META)

    def test_entities_in_a_list_are_refused(self) -> None:
        async def many(lights: list[Light]) -> None: ...

        with pytest.raises(PluginContractError, match="whole type"):
            read_operation("x.many", many, META)

    def test_a_helper_class_is_refused(self) -> None:
        async def odd(thing: Helper) -> None: ...

        with pytest.raises(PluginContractError, match="helper"):
            read_operation("x.odd", odd, META)

    def test_an_operation_without_one(self) -> None:
        spec = spec_of(cpu, "k8s.cpu", None)
        assert spec.entities == {}
        assert properties(spec.json_schema()) == {
            "hours": {"default": 6, "title": "Hours", "type": "integer"}
        }

    def test_schema_comes_from_the_given_generator(self) -> None:
        class Untitled(GenerateJsonSchema):
            def field_title_should_be_set(self, schema: object) -> bool:
                return False

        schema = spec_of(Light.follow).json_schema(generator=Untitled)
        assert "title" not in str(properties(schema)["leader"])


class TestCallerParameter:
    def test_it_is_named_and_is_no_argument(self) -> None:
        async def mine(caller: Caller, hours: int = 6) -> None: ...

        spec = read_operation("x.mine", mine, META)
        assert spec.caller == "caller"
        assert spec.params == ("hours",)
        assert list(properties(spec.json_schema())) == ["hours"]
        with pytest.raises(ValidationError):
            spec.args.model_validate({"caller": {"role": "owner", "name": "x"}})

    def test_an_operation_without_one(self) -> None:
        assert spec_of(cpu, "k8s.cpu", None).caller is None

    def test_it_must_be_the_whole_type(self) -> None:
        async def maybe(caller: Caller | None = None) -> None: ...

        with pytest.raises(PluginContractError, match="whole type"):
            read_operation("x.maybe", maybe, META)

    def test_one_operation_has_one(self) -> None:
        async def two(asker: Caller, other: Caller) -> None: ...

        with pytest.raises(PluginContractError, match="one Caller"):
            read_operation("x.two", two, META)


class TestOneOf:
    def test_the_state_field_is_read(self) -> None:
        assert spec_of(Light.set).one_of == {"effect": OneOf("effects")}

    def test_the_schema_names_the_state_field(self) -> None:
        effect = properties(spec_of(Light.set).json_schema())["effect"]
        assert effect == {
            "anyOf": [{"type": "string", "x-shelter-one-of": "effects"}, {"type": "null"}],
            "default": None,
            "title": "Effect",
        }

    def test_the_schema_joins_the_values_the_states_offer(self) -> None:
        states = [state(["Ocean", "Aurora"]), state(["Aurora", "Fire"])]
        effect = properties(spec_of(Light.set).json_schema(states))["effect"]
        assert isinstance(effect, dict)
        assert effect["anyOf"] == [
            {"enum": ["Aurora", "Fire", "Ocean"], "type": "string", "x-shelter-one-of": "effects"},
            {"type": "null"},
        ]

    def test_no_state_offers_no_value(self) -> None:
        effect = properties(spec_of(Light.set).json_schema([]))["effect"]
        assert isinstance(effect, dict)
        assert effect["anyOf"] == [
            {"enum": [], "type": "string", "x-shelter-one-of": "effects"},
            {"type": "null"},
        ]

    def test_the_marker_reads_the_values_of_a_state(self) -> None:
        assert OneOf("effects").allowed(state(["Ocean", "Fire"])) == ("Ocean", "Fire")

    def test_the_schema_does_not_change_the_model_schema(self) -> None:
        spec = spec_of(Light.set)
        spec.json_schema([state(["Ocean"])])
        assert "enum" not in str(spec.args.model_json_schema())

    def test_a_list_of_values_offers_their_ids(self) -> None:
        tv = TvState(apps=(App(id="netflix", name="Netflix"), App(id="youtube", name="YouTube")))
        assert OneOf("apps").allowed(tv) == ("netflix", "youtube")
        app = properties(spec_of(Tv.open, "box.tv.open", Tv).json_schema([tv]))["app"]
        assert app == {
            "enum": ["netflix", "youtube"],
            "title": "App",
            "type": "string",
            "x-shelter-one-of": "apps",
        }

    def test_values_without_an_id_are_refused(self) -> None:
        async def unnamed(self: Tv, app: Annotated[str, OneOf("unnamed")]) -> None: ...

        with pytest.raises(PluginContractError, match="list field"):
            read_operation("box.tv.unnamed", unnamed, META, Tv)

    def test_it_needs_an_entity_target(self) -> None:
        async def loose(effect: Annotated[str, OneOf("effects")]) -> None: ...

        with pytest.raises(PluginContractError, match="OneOf"):
            read_operation("x.loose", loose, META)

    def test_it_must_name_a_list_field_of_the_state(self) -> None:
        async def unknown(self: Light, effect: Annotated[str, OneOf("moods")]) -> None: ...

        async def scalar(self: Light, effect: Annotated[str, OneOf("effects_known")]) -> None: ...

        for fn in (unknown, scalar):
            with pytest.raises(PluginContractError, match="list field"):
                read_operation("x.effect", fn, META, Light)

    def test_a_non_str_is_refused(self) -> None:
        async def level(self: Light, level: Annotated[int, OneOf("effects")]) -> None: ...

        with pytest.raises(PluginContractError, match="OneOf"):
            read_operation("x.level", level, META, Light)

    def test_one_in_a_list_is_refused(self) -> None:
        async def effects(self: Light, effects: list[Annotated[str, OneOf("effects")]]) -> None: ...

        with pytest.raises(PluginContractError, match="OneOf"):
            read_operation("x.effects", effects, META, Light)


class TestWithin:
    def test_the_state_field_is_read(self) -> None:
        assert spec_of(Light.set).within == {"color_temp": Within("color_temp_range")}

    def test_the_schema_joins_the_bounds_of_the_states(self) -> None:
        states = [state(low=2500, high=6500), state(low=2700, high=9000), state()]
        color_temp = properties(spec_of(Light.set).json_schema(states))["color_temp"]
        assert isinstance(color_temp, dict)
        assert color_temp["anyOf"] == [
            {
                "maximum": 9000,
                "minimum": 2500,
                "type": "integer",
                "x-shelter-within": "color_temp_range",
            },
            {"type": "null"},
        ]

    def test_states_without_a_range_add_no_bounds(self) -> None:
        color_temp = properties(spec_of(Light.set).json_schema([state()]))["color_temp"]
        assert isinstance(color_temp, dict)
        assert color_temp["anyOf"] == [
            {"type": "integer", "x-shelter-within": "color_temp_range"},
            {"type": "null"},
        ]

    def test_the_marker_reads_the_bounds_of_a_state(self) -> None:
        within = Within("color_temp_range")
        assert within.bounds(state(low=2500, high=6500)) == Range(min=2500, max=6500)
        assert within.bounds(state()) is None

    def test_it_needs_an_entity_target(self) -> None:
        async def loose(kelvin: Annotated[int, Within("color_temp_range")]) -> None: ...

        with pytest.raises(PluginContractError, match="Within"):
            read_operation("x.loose", loose, META)

    def test_it_must_name_a_range_field_of_the_state(self) -> None:
        async def unknown(self: Light, kelvin: Annotated[int, Within("kelvin_range")]) -> None: ...

        async def scalar(self: Light, kelvin: Annotated[int, Within("color_temp")]) -> None: ...

        for fn in (unknown, scalar):
            with pytest.raises(PluginContractError, match="Range field"):
                read_operation("x.kelvin", fn, META, Light)

    def test_a_non_int_is_refused(self) -> None:
        async def level(
            self: Light, level: Annotated[float, Within("color_temp_range")]
        ) -> None: ...

        with pytest.raises(PluginContractError, match="Within"):
            read_operation("x.level", level, META, Light)

    def test_one_in_a_list_is_refused(self) -> None:
        async def levels(
            self: Light, levels: list[Annotated[int, Within("color_temp_range")]]
        ) -> None: ...

        with pytest.raises(PluginContractError, match="Within"):
            read_operation("x.levels", levels, META, Light)
