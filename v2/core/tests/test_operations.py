from collections.abc import Awaitable, Callable
from typing import Annotated

import pytest
from pydantic import BaseModel, ValidationError
from pydantic.json_schema import GenerateJsonSchema
from shelter_core import (
    Color,
    Entity,
    EntityType,
    OperationMeta,
    OperationSpec,
    Option,
    PluginContractError,
    Range,
    Ref,
    action,
    operation_meta,
    query,
    read_operation,
)


class Light(EntityType, capabilities={"effects"}):
    on: bool


META = OperationMeta(kind="action", description="x")


class Usage(BaseModel):
    cores: float


def light(local_id: str, effects: list[str]) -> Entity:
    return Entity.create(
        "tapo_home", "tapo", local_id, Light, local_id, capabilities={"effects"},
        options={"effects": effects},
    )  # fmt: skip


@action("Change a light", guests=True)
async def set_light(
    light: Ref[Light],
    on: bool | None = None,
    effect: Annotated[str, Option("effects")] | None = None,
) -> None: ...


@action("Change a light's white")
async def set_white(
    light: Ref[Light], kelvin: Annotated[int, Range("color_temp")] | None = None
) -> None: ...


def white(local_id: str, low: int, high: int) -> Entity:
    return Entity.create(
        "tapo_home", "tapo", local_id, Light, local_id, ranges={"color_temp": (low, high)}
    )


@query("CPU use", timeout=30)
async def cpu(hours: int = 6) -> Usage: ...


def spec_of(fn: Callable[..., Awaitable[object]], op_id: str = "tapo.op") -> OperationSpec:
    meta = operation_meta(fn)
    assert meta is not None
    return read_operation(op_id, fn, meta)


class TestMetadata:
    def test_action_defaults(self) -> None:
        meta = operation_meta(set_light)
        assert meta is not None
        assert (meta.kind, meta.agent, meta.ui, meta.confirm, meta.timeout) == (
            "action", True, True, False, 10.0,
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

    def test_plain_function_has_none(self) -> None:
        async def plain() -> None: ...

        assert operation_meta(plain) is None

    def test_timeout_must_be_positive(self) -> None:
        with pytest.raises(PluginContractError):
            action("x", timeout=0)

    def test_decorator_keeps_the_function(self) -> None:
        async def f() -> None: ...

        assert action("x")(f) is f


class TestEntityParameter:
    def test_entity_type_comes_from_ref(self) -> None:
        spec = spec_of(set_light)
        assert (spec.entity_param, spec.entity_type) == ("light", Light)

    def test_entity_is_sent_as_its_id(self) -> None:
        args = spec_of(set_light).args.model_validate({"light": "tapo_home.desk"})
        assert args.model_dump() == {"light": "tapo_home.desk", "on": None, "effect": None}

    def test_schema_lists_the_given_entities(self) -> None:
        schema = spec_of(set_light).json_schema([light("desk", []), light("hall", [])])
        assert schema["properties"]["light"] == {  # type: ignore[index]
            "description": "Entity id",
            "enum": ["tapo_home.desk", "tapo_home.hall"],
            "title": "Light",
            "type": "string",
        }
        assert schema["required"] == ["light"]

    def test_a_later_ref_names_another_entity(self) -> None:
        async def follow(light: Ref[Light], leader: Ref[Light], on: bool = True) -> None: ...

        spec = read_operation("x.follow", follow, META)
        assert (spec.entity_param, spec.entity_type) == ("light", Light)
        assert spec.refs == {"leader": Light}
        args = spec.args.model_validate({"light": "tapo_home.desk", "leader": "tapo_home.hall"})
        assert args.model_dump() == {
            "light": "tapo_home.desk",
            "leader": "tapo_home.hall",
            "on": True,
        }

    def test_a_later_ref_has_no_enum(self) -> None:
        async def follow(light: Ref[Light], leader: Ref[Light]) -> None: ...

        schema = read_operation("x.follow", follow, META).json_schema([light("desk", [])])
        assert schema["properties"]["leader"] == {  # type: ignore[index]
            "description": "Entity id",
            "title": "Leader",
            "type": "string",
        }

    def test_optional_ref_is_refused(self) -> None:
        async def maybe(light: Ref[Light] | None = None) -> None: ...

        with pytest.raises(PluginContractError, match="whole type"):
            read_operation("x.maybe", maybe, META)

    def test_ref_in_a_list_is_refused(self) -> None:
        async def many(lights: list[Ref[Light]]) -> None: ...

        with pytest.raises(PluginContractError, match="whole type"):
            read_operation("x.many", many, META)

    def test_operation_without_entity(self) -> None:
        spec = spec_of(cpu)
        assert (spec.entity_param, spec.entity_type) == (None, None)
        assert spec.json_schema([])["properties"] == {
            "hours": {"default": 6, "title": "Hours", "type": "integer"}
        }

    def test_schema_asks_for_the_connection_while_more_than_one_runs(self) -> None:
        spec = spec_of(cpu)
        schema = spec.json_schema([], connections=["k8s_home", "k8s_lab"])
        assert schema["properties"]["connection"] == {  # type: ignore[index]
            "description": "The connection to run it on",
            "enum": ["k8s_home", "k8s_lab"],
            "type": "string",
        }
        assert schema["required"] == ["connection"]
        assert "connection" not in spec.json_schema([], connections=["k8s_home"])["properties"]  # type: ignore[operator]

    def test_schema_comes_from_the_given_generator(self) -> None:
        class Untitled(GenerateJsonSchema):
            def field_title_should_be_set(self, schema: object) -> bool:
                return False

        schema = spec_of(set_light).json_schema([light("desk", [])], generator=Untitled)
        assert schema["properties"]["light"] == {  # type: ignore[index]
            "description": "Entity id",
            "enum": ["tapo_home.desk"],
            "type": "string",
        }

    def test_schema_takes_no_connection_with_an_entity(self) -> None:
        schema = spec_of(set_light).json_schema([], connections=["tapo_home", "tapo_lab"])
        assert "connection" not in schema["properties"]  # type: ignore[operator]

    def test_connection_is_reserved_without_an_entity(self) -> None:
        async def scan(connection: str) -> None: ...

        with pytest.raises(PluginContractError, match="connection"):
            read_operation("x.scan", scan, META)

    def test_connection_is_a_parameter_with_an_entity(self) -> None:
        async def pick(light: Ref[Light], connection: str) -> None: ...

        assert read_operation("x.pick", pick, META).params == ("light", "connection")


class TestOptionParameter:
    def test_option_key_is_read(self) -> None:
        assert spec_of(set_light).options == {"effect": "effects"}

    def test_schema_enum_joins_the_entities_options(self) -> None:
        entities = [light("desk", ["Ocean", "Aurora"]), light("hall", ["Aurora", "Fire"])]
        effect = spec_of(set_light).json_schema(entities)["properties"]["effect"]  # type: ignore[index]
        assert effect["anyOf"] == [  # type: ignore[index]
            {"enum": ["Aurora", "Fire", "Ocean"], "type": "string"},
            {"type": "null"},
        ]

    def test_schema_does_not_change_the_model_schema(self) -> None:
        spec = spec_of(set_light)
        spec.json_schema([light("desk", ["Ocean"])])
        assert "enum" not in str(spec.args.model_json_schema())

    def test_option_needs_an_entity(self) -> None:
        async def loose(effect: Annotated[str, Option("effects")]) -> None: ...

        with pytest.raises(PluginContractError, match="Option"):
            read_operation("x.loose", loose, META)

    def test_option_on_a_non_str_is_refused(self) -> None:
        async def level(light: Ref[Light], level: Annotated[int, Option("levels")]) -> None: ...

        with pytest.raises(PluginContractError, match="Option"):
            read_operation("x.level", level, META)

    def test_option_in_a_list_is_refused(self) -> None:
        async def effects(
            light: Ref[Light], effects: list[Annotated[str, Option("effects")]]
        ) -> None: ...

        with pytest.raises(PluginContractError, match="Option"):
            read_operation("x.effects", effects, META)


class TestSignature:
    def test_unknown_argument_is_refused(self) -> None:
        with pytest.raises(ValidationError):
            spec_of(cpu).args.model_validate({"hours": 1, "days": 2})

    def test_argument_is_validated(self) -> None:
        with pytest.raises(ValidationError):
            spec_of(cpu).args.model_validate({"hours": "many"})

    def test_parameters_keep_their_order(self) -> None:
        assert spec_of(set_light).params == ("light", "on", "effect")

    def test_self_is_skipped(self) -> None:
        class Thing:
            async def op(self, hours: int) -> None: ...

        assert read_operation("x.op", Thing.op, META).params == ("hours",)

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

    def test_untyped_parameter_is_refused(self) -> None:
        async def untyped(hours) -> None: ...  # pyright: ignore[reportMissingParameterType, reportUnknownParameterType]

        with pytest.raises(PluginContractError, match="type"):
            read_operation("x.untyped", untyped, META)  # pyright: ignore[reportUnknownArgumentType]


class TestRangeParameter:
    def test_range_key_is_read(self) -> None:
        assert spec_of(set_white).ranges == {"kelvin": "color_temp"}
        assert spec_of(set_light).ranges == {}

    def test_schema_bounds_join_the_entities_ranges(self) -> None:
        entities = [white("strip", 2500, 6500), white("bulb", 2700, 9000), light("desk", [])]
        kelvin = spec_of(set_white).json_schema(entities)["properties"]["kelvin"]  # type: ignore[index]
        assert kelvin["anyOf"] == [  # type: ignore[index]
            {"maximum": 9000, "minimum": 2500, "type": "integer"},
            {"type": "null"},
        ]

    def test_schema_without_ranges_has_no_bounds(self) -> None:
        kelvin = spec_of(set_white).json_schema([light("desk", [])])["properties"]["kelvin"]  # type: ignore[index]
        assert kelvin["anyOf"] == [{"type": "integer"}, {"type": "null"}]  # type: ignore[index]

    def test_range_needs_an_entity(self) -> None:
        async def loose(kelvin: Annotated[int, Range("color_temp")]) -> None: ...

        with pytest.raises(PluginContractError, match="Range"):
            read_operation("x.loose", loose, META)

    def test_range_on_a_non_int_is_refused(self) -> None:
        async def level(light: Ref[Light], level: Annotated[float, Range("levels")]) -> None: ...

        with pytest.raises(PluginContractError, match="Range"):
            read_operation("x.level", level, META)

    def test_range_in_a_list_is_refused(self) -> None:
        async def levels(
            light: Ref[Light], levels: list[Annotated[int, Range("levels")]]
        ) -> None: ...

        with pytest.raises(PluginContractError, match="Range"):
            read_operation("x.levels", levels, META)
