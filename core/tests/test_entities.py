from typing import Annotated, get_args

import pytest
from pydantic import ValidationError
from shelter_core import (
    Entity,
    EntityType,
    Option,
    PluginContractError,
    Range,
    Ref,
    Step,
)


class Light(EntityType, capabilities={"brightness", "effects"}):
    on: bool
    brightness: int | None = None

    def describe(self) -> str:
        return "on" if self.on else "off"

    def capture(self, entity: Ref["Light"]) -> Step | None:
        return Step(op="tapo.set_light", args={"light": entity.id, "on": self.on})


class MediaPlayer(EntityType, contract=True, capabilities={"play", "pause"}):
    state: str


class DimmableLight(Light):
    pass


class HTTPSensor(EntityType, name="sensor"):
    value: float


def light(**kwargs: object) -> Entity:
    args: dict[str, object] = {
        "connection": "tapo_office",
        "plugin": "tapo",
        "local_id": "desk",
        "type": Light,
        "name": "Desk",
    }
    return Entity.create(**{**args, **kwargs})  # type: ignore[arg-type]


class TestTypeIds:
    def test_plugin_type_is_namespaced(self) -> None:
        assert Light.type_id("tapo") == "tapo.light"

    def test_name_is_snake_case_of_the_class(self) -> None:
        assert MediaPlayer.type_name() == "media_player"

    def test_contract_type_is_bare(self) -> None:
        assert MediaPlayer.type_id("spotify") == "media_player"

    def test_explicit_name(self) -> None:
        assert HTTPSensor.type_id("k8s") == "k8s.sensor"

    def test_subclass_names_itself(self) -> None:
        assert DimmableLight.type_id("tapo") == "tapo.dimmable_light"

    def test_field_named_like_a_class_setting_is_refused(self) -> None:
        with pytest.raises(PluginContractError):

            class Clash(EntityType):  # pyright: ignore[reportUnusedClass]
                contract: bool  # pyright: ignore[reportIncompatibleVariableOverride]

    def test_bad_name_is_refused(self) -> None:
        with pytest.raises(PluginContractError):

            class Bad(EntityType, name="Has.Dot"):  # pyright: ignore[reportUnusedClass]
                pass

    def test_entity_type_id_uses_its_plugin(self) -> None:
        assert light().type_id == "tapo.light"


class TestCapabilities:
    def test_declared_on_the_type(self) -> None:
        assert Light.capabilities == frozenset({"brightness", "effects"})

    def test_inherited_unless_given(self) -> None:
        assert DimmableLight.capabilities == Light.capabilities

    def test_none_by_default(self) -> None:
        assert HTTPSensor.capabilities == frozenset()

    def test_entity_supports_its_own(self) -> None:
        entity = light(capabilities={"brightness"})
        assert entity.supports("brightness")
        assert not entity.supports("effects")

    def test_unknown_capability_is_refused(self) -> None:
        with pytest.raises(PluginContractError, match="color"):
            light(capabilities={"brightness", "color"})


class TestEntity:
    def test_id_joins_connection_and_local_id(self) -> None:
        entity = light()
        assert entity.id == "tapo_office.desk"
        assert entity.local_id == "desk"

    @pytest.mark.parametrize("local_id", ["", "a.b"])
    def test_bad_local_id_is_refused(self, local_id: str) -> None:
        with pytest.raises(PluginContractError):
            light(local_id=local_id)

    def test_options_become_tuples(self) -> None:
        entity = light(options={"effects": ["Aurora", "Ocean"]})
        assert entity.options == {"effects": ("Aurora", "Ocean")}

    def test_option_values_must_not_be_a_str(self) -> None:
        with pytest.raises(PluginContractError):
            light(options={"effects": "Aurora"})

    def test_ranges_are_integer_bounds(self) -> None:
        entity = light(ranges={"color_temp": (2500, 6500)})
        assert entity.ranges == {"color_temp": (2500, 6500)}
        assert light().ranges == {}

    @pytest.mark.parametrize("bounds", [(6500, 2500), (1.5, 3), (1, 2, 3), 5])
    def test_a_range_must_be_ordered_integers(self, bounds: tuple[int, int]) -> None:
        with pytest.raises(PluginContractError, match="range"):
            light(ranges={"color_temp": bounds})

    def test_is_hashable(self) -> None:
        assert len({light(options={"effects": ["A"]}), light(options={"effects": ["A"]})}) == 1

    def test_owner_only_by_default(self) -> None:
        assert light().guests is False
        assert light(guests=True).guests is True


class TestValues:
    def test_value_is_validated(self) -> None:
        with pytest.raises(ValidationError):
            Light.model_validate({"on": "maybe"})

    def test_unknown_field_is_refused(self) -> None:
        with pytest.raises(ValidationError):
            Light.model_validate({"on": True, "colour": "red"})

    def test_value_is_immutable(self) -> None:
        value = Light(on=True)
        with pytest.raises(ValidationError):
            value.on = False

    def test_describe(self) -> None:
        assert Light(on=True).describe() == "on"

    def test_default_describe_lists_set_fields(self) -> None:
        assert HTTPSensor(value=2.5).describe() == "value=2.5"

    def test_capture_returns_a_step(self) -> None:
        step = Light(on=False).capture(Ref(light()))
        assert step == Step(op="tapo.set_light", args={"light": "tapo_office.desk", "on": False})

    def test_default_capture_is_none(self) -> None:
        assert HTTPSensor(value=1).capture(Ref(light())) is None


class TestRefAndOption:
    def test_ref_reads_its_entity(self) -> None:
        ref = Ref[Light](light())
        assert (ref.id, ref.local_id, ref.connection) == ("tapo_office.desk", "desk", "tapo_office")

    def test_ref_keeps_its_type_argument(self) -> None:
        assert get_args(Ref[Light]) == (Light,)

    def test_option_is_annotation_metadata(self) -> None:
        assert get_args(Annotated[str, Option("effects")])[1] == Option("effects")

    def test_range_is_annotation_metadata(self) -> None:
        assert get_args(Annotated[int, Range("color_temp")])[1] == Range("color_temp")
