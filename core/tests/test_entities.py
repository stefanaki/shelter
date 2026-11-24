from typing import Annotated, get_args

import pytest
from pydantic import Field, ValidationError
from shelter_core import (
    Call,
    Entity,
    Event,
    OneOf,
    Percent,
    PluginContractError,
    Range,
    ReportedStatus,
    State,
    Within,
)


class LightState(State):
    on: bool
    brightness: Percent | None = None
    color_temp_range: Range | None = None
    effects: list[str] = Field(default_factory=list[str])


class Light(Entity[LightState], package="tapo"):
    def __init__(self, local_id: str, name: str = "Desk", guests: bool = False) -> None:
        super().__init__(local_id, name=name, guests=guests)

    def capture(self) -> Call | None:
        return Call(target=self.id, op="tapo.light.set", args={"on": self.state.on})


class SensorState(State):
    value: float


class HTTPSensor(Entity[SensorState], package="k8s"):
    pass


class PlayerState(State):
    playing: bool


class Player(Entity[PlayerState], package="media"):
    pass


class SpotifyPlayer(Player, package="spotify", type_name="player"):
    pass


class Pressed(Event, package="demo"):
    clicks: int


class Held(Event, package="demo"):
    seconds: float


class Released(Event, package="demo"):
    pass


class ButtonState(State):
    battery: Percent


class Button(Entity[ButtonState], package="demo", events=[Pressed]):
    pass


class Remote(Button, package="demo", events=[Held]):
    pass


class Host:
    def __init__(self) -> None:
        self.states: list[tuple[str, State | None, ReportedStatus]] = []
        self.events: list[tuple[str, Event]] = []

    def state_changed(self, entity_id: str, state: State | None, status: ReportedStatus) -> None:
        self.states.append((entity_id, state, status))

    def event_emitted(self, entity_id: str, event: Event) -> None:
        self.events.append((entity_id, event))


def added[E: Entity[State]](
    entity: E, host: Host | None = None, *, restored: State | None = None
) -> E:
    entity.attach("tapo_office", host or Host(), restored=restored)
    return entity


class TestTypes:
    def test_type_id_is_the_package_and_the_class_name_in_snake_case(self) -> None:
        assert (Light.type_id, HTTPSensor.type_id) == ("tapo.light", "k8s.http_sensor")

    def test_the_package_comes_from_the_module(self) -> None:
        class Lamp(Entity[LightState]):
            __module__ = "shelter_tapo.entities"

        assert Lamp.type_id == "tapo.lamp"

    def test_a_module_outside_a_shelter_package_needs_a_package(self) -> None:
        with pytest.raises(PluginContractError, match="package"):

            class Lamp(Entity[LightState]):  # pyright: ignore[reportUnusedClass]
                __module__ = "lamps"

    def test_an_explicit_type_name(self) -> None:
        assert SpotifyPlayer.type_id == "spotify.player"

    @pytest.mark.parametrize("type_name", ["Has.Dot", "Upper", "", "9lives"])
    def test_a_bad_type_name_is_refused(self, type_name: str) -> None:
        with pytest.raises(PluginContractError, match="type name"):

            class Bad(Entity[LightState], package="demo", type_name=type_name):  # pyright: ignore[reportUnusedClass]
                pass

    def test_types_list_the_class_and_every_entity_class_above_it_most_specific_first(
        self,
    ) -> None:
        assert SpotifyPlayer.types == ("spotify.player", "media.player")
        assert Light("desk").types == ("tapo.light",)

    def test_the_state_model_comes_from_the_type_argument(self) -> None:
        assert (Light.state_model, SpotifyPlayer.state_model) == (LightState, PlayerState)

    def test_the_state_model_of_a_generic_class_is_its_bound(self) -> None:
        class Speaker[S: PlayerState](Entity[S], package="media"):
            pass

        assert Speaker.state_model is PlayerState


class TestEntity:
    def test_id_joins_connection_and_local_id(self) -> None:
        light = added(Light("desk"))
        assert (light.id, light.local_id) == ("tapo_office.desk", "desk")

    def test_id_is_unknown_until_a_connection_adds_the_entity(self) -> None:
        with pytest.raises(PluginContractError, match="desk"):
            _ = Light("desk").id

    @pytest.mark.parametrize("local_id", ["", "a.b"])
    def test_bad_local_id_is_refused(self, local_id: str) -> None:
        with pytest.raises(PluginContractError, match="local id"):
            Light(local_id)

    def test_name_and_guests(self) -> None:
        assert (Light("desk").name, Light("desk").guests) == ("Desk", False)
        assert Light("desk", name="Lamp", guests=True).guests is True

    def test_an_entity_is_added_once(self) -> None:
        light = added(Light("desk"))
        with pytest.raises(PluginContractError, match="already"):
            light.attach("tapo_other", Host())

    def test_connection_is_none_until_added_and_stays_after_detach(self) -> None:
        light = Light("desk")
        assert light.connection is None
        added(light)
        light.detach()
        assert light.connection == "tapo_office"


class TestState:
    def test_set_replaces_the_state(self) -> None:
        light = Light("desk")
        light.state = LightState(on=True, brightness=40)
        light.state = LightState(on=False)
        assert (light.state, light.status) == (LightState(on=False), "live")

    def test_update_merges_into_the_state(self) -> None:
        light = Light("desk")
        light.state = LightState(on=True, brightness=40)
        light.update(on=False)
        assert light.state == LightState(on=False, brightness=40)

    def test_update_sets_a_field_to_none(self) -> None:
        light = Light("desk")
        light.state = LightState(on=True, brightness=40)
        light.update(brightness=None)
        assert light.state.brightness is None

    @pytest.mark.parametrize("changes", [{"brightness": 140}, {"on": "maybe"}, {"colour": "red"}])
    def test_update_refuses_an_invalid_state_and_keeps_the_old_one(
        self, changes: dict[str, object]
    ) -> None:
        light = Light("desk")
        light.state = LightState(on=True)
        with pytest.raises(PluginContractError, match=r"tapo\.light"):
            light.update(**changes)
        assert light.state == LightState(on=True)

    def test_a_state_of_another_model_is_refused(self) -> None:
        light = Light("desk")
        with pytest.raises(PluginContractError, match="SensorState"):
            light.state = SensorState(value=1)  # pyright: ignore[reportAttributeAccessIssue]

    def test_there_is_no_state_before_the_first(self) -> None:
        light = Light("desk")
        assert light.status is None
        with pytest.raises(PluginContractError, match="no state"):
            _ = light.state
        with pytest.raises(PluginContractError, match="no state"):
            light.update(on=True)

    def test_update_keeps_an_aliased_field(self) -> None:
        class DimmerState(State):
            level: int = Field(alias="lvl")
            on: bool

        class Dimmer(Entity[DimmerState], package="demo"):
            pass

        dimmer = Dimmer("hall", name="Hall")
        dimmer.state = DimmerState.model_validate({"lvl": 3, "on": True})
        dimmer.update(on=False)
        dimmer.update(level=5)
        assert (dimmer.state.level, dimmer.state.on) == (5, False)

    def test_offline_keeps_the_last_state(self) -> None:
        light = Light("desk")
        light.state = LightState(on=True)
        light.offline()
        assert (light.state, light.status) == (LightState(on=True), "offline")

    def test_a_state_is_frozen_and_refuses_unknown_fields(self) -> None:
        state = LightState(on=True)
        with pytest.raises(ValidationError):
            state.on = False
        with pytest.raises(ValidationError):
            LightState.model_validate({"on": True, "colour": "red"})


class TestReports:
    def test_adding_reports_the_state_set_before(self) -> None:
        host = Host()
        light = Light("desk")
        light.state = LightState(on=True)
        added(light, host)
        assert host.states == [("tapo_office.desk", LightState(on=True), "live")]

    def test_adding_reports_nothing_without_a_state(self) -> None:
        host = Host()
        added(Light("desk"), host)
        assert host.states == []

    def test_each_change_is_reported_and_an_equal_state_is_not(self) -> None:
        host = Host()
        light = added(Light("desk"), host)
        light.state = LightState(on=True)
        light.state = LightState(on=True)
        light.update(on=True)
        light.update(on=False)
        assert host.states == [
            ("tapo_office.desk", LightState(on=True), "live"),
            ("tapo_office.desk", LightState(on=False), "live"),
        ]

    def test_offline_is_reported_once_and_an_equal_state_brings_it_back(self) -> None:
        host = Host()
        light = added(Light("desk"), host)
        light.offline()
        light.state = LightState(on=True)
        light.offline()
        light.offline()
        light.state = LightState(on=True)
        assert [status for _, _, status in host.states] == ["offline", "live", "offline", "live"]
        assert host.states[0] == ("tapo_office.desk", None, "offline")

    def test_a_detached_entity_reports_nothing(self) -> None:
        host = Host()
        light = added(Light("desk"), host)
        light.detach()
        light.state = LightState(on=True)
        assert (host.states, light.state) == ([], LightState(on=True))


class TestRestored:
    def test_the_restored_state_is_the_state_until_the_plugin_sets_one(self) -> None:
        host = Host()
        light = added(Light("desk"), host, restored=LightState(on=True, brightness=40))
        assert (light.state, light.status, host.states) == (
            LightState(on=True, brightness=40),
            None,
            [],
        )

    def test_update_merges_into_the_restored_state(self) -> None:
        host = Host()
        light = added(Light("desk"), host, restored=LightState(on=True, brightness=40))
        light.update(on=False)
        assert host.states == [("tapo_office.desk", LightState(on=False, brightness=40), "live")]

    def test_setting_the_restored_state_confirms_it(self) -> None:
        host = Host()
        light = added(Light("desk"), host, restored=LightState(on=True))
        light.state = LightState(on=True)
        assert host.states == [("tapo_office.desk", LightState(on=True), "live")]

    def test_offline_keeps_the_restored_state(self) -> None:
        host = Host()
        light = added(Light("desk"), host, restored=LightState(on=True))
        light.offline()
        assert host.states == [("tapo_office.desk", LightState(on=True), "offline")]

    def test_a_state_set_before_adding_wins(self) -> None:
        host = Host()
        light = Light("desk")
        light.state = LightState(on=False)
        added(light, host, restored=LightState(on=True))
        assert host.states == [("tapo_office.desk", LightState(on=False), "live")]

    def test_a_restored_state_of_another_model_is_refused(self) -> None:
        with pytest.raises(PluginContractError, match="SensorState"):
            added(Light("desk"), restored=SensorState(value=1))


class TestEvents:
    def test_an_event_type_id_is_the_package_and_its_name(self) -> None:
        assert Pressed.type_id == "demo.pressed"

    def test_a_declared_event_is_emitted(self) -> None:
        host = Host()
        button = added(Button("hall", name="Hall"), host)
        button.emit(Pressed(clicks=2))
        assert host.events == [("tapo_office.hall", Pressed(clicks=2))]

    def test_an_undeclared_event_is_refused(self) -> None:
        button = added(Button("hall", name="Hall"))
        with pytest.raises(PluginContractError, match=r"demo\.released"):
            button.emit(Released())

    def test_a_subclass_emits_its_own_events_and_those_above_it(self) -> None:
        host = Host()
        remote = added(Remote("tv", name="TV"), host)
        remote.emit(Pressed(clicks=1))
        remote.emit(Held(seconds=1.5))
        assert [event for _, event in host.events] == [Pressed(clicks=1), Held(seconds=1.5)]
        assert Remote.events == (Pressed, Held)

    def test_a_class_above_does_not_get_the_events_of_a_subclass(self) -> None:
        with pytest.raises(PluginContractError, match=r"demo\.held"):
            added(Button("hall", name="Hall")).emit(Held(seconds=1))

    def test_an_event_without_a_connection_is_dropped(self) -> None:
        Button("hall", name="Hall").emit(Pressed(clicks=1))

    def test_an_event_is_frozen(self) -> None:
        with pytest.raises(ValidationError):
            Pressed(clicks=1).clicks = 2


class TestCapture:
    def test_capture_gives_the_call_that_brings_the_state_back(self) -> None:
        light = added(Light("desk"))
        light.state = LightState(on=False)
        assert light.capture() == Call(
            target="tapo_office.desk", op="tapo.light.set", args={"on": False}
        )

    def test_default_capture_is_none(self) -> None:
        assert HTTPSensor("cpu", name="CPU").capture() is None

    def test_a_call_has_no_arguments_by_default(self) -> None:
        assert Call(target="tapo_office.desk", op="tapo.light.toggle").args == {}


class TestParameterMarkers:
    def test_one_of_names_a_state_field(self) -> None:
        assert get_args(Annotated[str, OneOf("effects")])[1] == OneOf("effects")

    def test_within_names_a_state_field(self) -> None:
        assert get_args(Annotated[int, Within("color_temp_range")])[1] == Within("color_temp_range")
