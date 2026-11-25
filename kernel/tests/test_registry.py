import json

import pytest
from shelter.registry import EntityRecord, Registry
from shelter_core import (
    Change,
    Entity,
    EntityAdded,
    EntityInfo,
    EntityRemoved,
    Event,
    EventEmitted,
    PluginContractError,
    State,
    StateChanged,
)


class LampState(State):
    on: bool
    brightness: int | None = None


class Lamp(Entity[LampState], package="hello"):
    def __init__(self, local_id: str, name: str = "Desk", guests: bool = False) -> None:
        super().__init__(local_id, name=name, guests=guests)


class Dimmer(Lamp, package="hello"):
    pass


class GaugeState(State):
    level: int


class Pressed(Event, package="hello"):
    clicks: int


class Gauge(Entity[GaugeState], package="hello", events=[Pressed]):
    def __init__(self, local_id: str) -> None:
        super().__init__(local_id, name="Tank")


class Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def registry(clock: Clock) -> Registry:
    return Registry(clock)


@pytest.fixture
def changes(registry: Registry) -> list[Change]:
    seen: list[Change] = []
    registry.watch(seen.append)
    return seen


def states(changes: list[Change]) -> list[StateChanged]:
    return [c for c in changes if isinstance(c, StateChanged)]


def lamp_record(entity_id: str, name: str = "Desk") -> EntityRecord:
    return EntityRecord(entity_id, name, ("hello.lamp",), guests=False)


class TestState:
    def test_a_state_is_held_and_watched(self, registry: Registry, changes: list[Change]) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)

        new = registry.state("hello.desk")
        assert new is not None
        assert (new.value, new.status, new.at) == (LampState(on=True), "live", 100.0)
        assert changes == [EntityAdded("hello.desk"), StateChanged("hello.desk", None, new)]

    def test_an_equal_live_value_changes_nothing(
        self, registry: Registry, changes: list[Change], clock: Clock
    ) -> None:
        registry.add("hello", Lamp("desk"))
        registry.state_changed("hello.desk", LampState(on=True), "live")
        clock.now = 200.0
        registry.state_changed("hello.desk", LampState(on=True), "live")

        assert len(states(changes)) == 1
        assert registry.state("hello.desk") == states(changes)[0].new

    def test_offline_keeps_the_value_until_a_new_one(
        self, registry: Registry, changes: list[Change], clock: Clock
    ) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)
        clock.now = 200.0
        lamp.offline()

        off = registry.state("hello.desk")
        assert off is not None
        assert (off.value, off.status, off.at) == (LampState(on=True), "offline", 200.0)

        lamp.state = LampState(on=True)
        back = registry.state("hello.desk")
        assert back is not None and back.status == "live"
        assert len(states(changes)) == 3

    def test_offline_without_a_value(self, registry: Registry) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.offline()

        off = registry.state("hello.desk")
        assert off is not None and (off.value, off.status) == (None, "offline")

    def test_a_change_is_encoded_once_as_the_state_message(self, registry: Registry) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True, brightness=40)

        new = registry.state("hello.desk")
        assert new is not None
        assert json.loads(new.encoded) == {
            "type": "state",
            "id": "hello.desk",
            "value": {"on": True, "brightness": 40},
            "status": "live",
            "at": 100.0,
        }
        assert registry.state("hello.desk") is new

    def test_an_unknown_entity_has_no_state(self, registry: Registry) -> None:
        assert registry.state("hello.desk") is None


class TestEntities:
    def test_an_added_entity_is_listed_and_held(self, registry: Registry) -> None:
        lamp = Lamp("desk", name="Desk lamp", guests=True)
        registry.add("hello", lamp)

        assert registry.entities() == [
            EntityInfo("hello.desk", "hello", "Desk lamp", ("hello.lamp",), guests=True)
        ]
        assert registry.entity("hello.desk") is lamp
        assert lamp.id == "hello.desk"

    def test_entities_of_a_type_include_its_subclasses(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk"))
        registry.add("hello", Dimmer("hall", name="Hall"))
        registry.add("hello", Gauge("tank"))

        assert [e.id for e in registry.entities("hello.lamp")] == ["hello.desk", "hello.hall"]
        assert [e.id for e in registry.entities("hello.dimmer")] == ["hello.hall"]
        assert registry.entities("hello.gone") == []

    def test_an_entity_is_added_once(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk"))
        with pytest.raises(PluginContractError, match="desk"):
            registry.add("hello", Lamp("desk"))

    def test_an_entity_object_is_added_once_and_a_refusal_changes_nothing(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        registry.restore(lamp_record("other.desk"), LampState(on=True), at=50.0)
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        before = list(changes)
        with pytest.raises(PluginContractError, match="already"):
            registry.add("other", lamp)

        assert changes == before
        assert registry.entity("other.desk") is None
        assert [e.id for e in registry.entities()] == ["other.desk", "hello.desk"]
        restored = registry.state("other.desk")
        assert restored is not None and restored.status == "restored"
        assert lamp.id == "hello.desk"

    def test_a_removed_entity_leaves(self, registry: Registry, changes: list[Change]) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)
        registry.remove("hello.desk")
        registry.remove("hello.desk")
        lamp.state = LampState(on=False)

        assert (registry.state("hello.desk"), registry.entity("hello.desk")) == (None, None)
        assert registry.entities() == []
        assert changes[-1] == EntityRemoved("hello.desk")
        assert len(states(changes)) == 1

    def test_a_stopped_connection_keeps_its_entities_offline(
        self, registry: Registry, changes: list[Change], clock: Clock
    ) -> None:
        lamp = Lamp("desk")
        other = Lamp("desk")
        registry.add("hello", lamp)
        registry.add("hello", Gauge("tank"))
        registry.add("other", other)
        lamp.state = LampState(on=True)
        clock.now = 200.0

        registry.stopped("hello")
        lamp.state = LampState(on=False)

        desk = registry.state("hello.desk")
        assert desk is not None
        assert (desk.value, desk.status, desk.at) == (LampState(on=True), "offline", 200.0)
        tank = registry.state("hello.tank")
        assert tank is not None and (tank.value, tank.status) == (None, "offline")
        assert registry.state("other.desk") is None
        assert [e.id for e in registry.entities()] == ["hello.desk", "hello.tank", "other.desk"]
        assert (registry.entity("hello.desk"), registry.entity("other.desk")) == (None, other)
        assert not any(isinstance(c, EntityRemoved) for c in changes)

    def test_an_entity_added_again_starts_from_its_last_state(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        first = Lamp("desk")
        registry.add("hello", first)
        first.state = LampState(on=True, brightness=40)
        registry.stopped("hello")

        again = Lamp("desk", name="Renamed")
        registry.add("hello", again)
        again.update(on=False)

        assert again.state == LampState(on=False, brightness=40)
        assert [e.name for e in registry.entities()] == ["Renamed"]
        assert changes.count(EntityAdded("hello.desk")) == 2

    def test_a_start_drops_the_entities_it_did_not_add_again(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        registry.add("hello", Lamp("desk"))
        registry.add("hello", Lamp("hall"))
        registry.add("other", Lamp("desk"))
        registry.stopped("hello")
        registry.stopped("other")
        registry.add("hello", Lamp("desk"))

        registry.started("hello")

        assert [e.id for e in registry.entities()] == ["hello.desk", "other.desk"]
        assert registry.state("hello.hall") is None
        assert changes[-1] == EntityRemoved("hello.hall")

    def test_forget_drops_every_entity_of_the_connection(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        lamp = Lamp("desk")
        registry.add("home", lamp)
        registry.restore(lamp_record("home.hall"), LampState(on=False), 1.0)
        registry.add("home_2", Lamp("desk"))

        registry.forget("home")
        lamp.state = LampState(on=True)

        assert (registry.state("home.desk"), registry.state("home.hall")) == (None, None)
        assert [e.id for e in registry.entities()] == ["home_2.desk"]
        assert [c for c in changes if isinstance(c, EntityRemoved)] == [
            EntityRemoved("home.desk"),
            EntityRemoved("home.hall"),
        ]


class TestDisabled:
    def test_a_disabled_connections_entities_are_not_listed_but_keep_their_state(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        registry.add("other", Lamp("desk"))
        lamp.state = LampState(on=True)
        registry.stopped("hello")

        registry.disabled("hello")

        assert [e.id for e in registry.entities()] == ["other.desk"]
        assert registry.entity("hello.desk") is None
        hidden = registry.state("hello.desk")
        assert hidden is not None and hidden.value == LampState(on=True)
        assert changes[-1] == EntityRemoved("hello.desk")

    def test_enabling_it_again_brings_them_back_as_restored(
        self, registry: Registry, changes: list[Change], clock: Clock
    ) -> None:
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)
        registry.stopped("hello")
        registry.disabled("hello")
        clock.now = 300.0

        registry.enabled("hello")

        back = registry.state("hello.desk")
        assert back is not None
        assert (back.value, back.status, back.at) == (LampState(on=True), "restored", 100.0)
        assert [e.id for e in registry.entities()] == ["hello.desk"]
        assert changes[-2:] == [EntityAdded("hello.desk"), StateChanged("hello.desk", None, back)]

    def test_a_restored_entity_of_a_disabled_connection_is_hidden(self, registry: Registry) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)

        registry.disabled("hello")
        registry.restore(lamp_record("hello.desk"), LampState(on=False), at=60.0)

        assert registry.entities() == []
        hidden = registry.state("hello.desk")
        assert hidden is not None
        assert (hidden.value, hidden.status, hidden.at) == (LampState(on=True), "restored", 50.0)

    def test_a_restored_entity_is_hidden_offline_once_an_attempt_has_stopped(
        self, registry: Registry
    ) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        registry.stopped("hello")

        registry.disabled("hello")

        hidden = registry.state("hello.desk")
        assert hidden is not None and (hidden.value, hidden.status) == (
            LampState(on=True),
            "offline",
        )

    def test_adding_a_hidden_entity_brings_it_back(self, registry: Registry) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        registry.disabled("hello")
        lamp = Lamp("desk")

        registry.add("hello", lamp)

        assert lamp.state == LampState(on=True)
        assert [e.id for e in registry.entities()] == ["hello.desk"]

    def test_forget_drops_hidden_entities_too(self, registry: Registry) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        registry.disabled("hello")

        registry.forget("hello")
        registry.enabled("hello")

        assert (registry.state("hello.desk"), registry.entities()) == (None, [])


class TestGuests:
    def test_the_owners_override_wins_over_the_plugins_default(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk", guests=False))
        registry.add("hello", Lamp("hall", guests=True))

        registry.override_guests("hello", {"desk": True, "hall": False})

        assert [e.guests for e in registry.entities()] == [True, False]

    def test_an_override_holds_for_later_runs_and_restored_entities(
        self, registry: Registry
    ) -> None:
        registry.override_guests("hello", {"desk": True, "hall": True})
        registry.restore(lamp_record("hello.hall"), LampState(on=False), 1.0)
        registry.add("hello", Lamp("desk"))

        assert [e.guests for e in registry.entities()] == [True, True]

    def test_without_an_override_the_plugins_default_is_back(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk", guests=True))
        registry.override_guests("hello", {"desk": False})
        registry.override_guests("hello", {})

        assert [e.guests for e in registry.entities()] == [True]

    def test_info_gives_one_listed_entity_with_the_override(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk", guests=False))
        registry.override_guests("hello", {"desk": True})

        assert registry.info("hello.desk") == EntityInfo(
            "hello.desk", "hello", "Desk", ("hello.lamp",), guests=True
        )
        registry.disabled("hello")
        assert registry.info("hello.desk") is None


class TestRestore:
    def test_a_restored_value_is_known_as_restored(
        self, registry: Registry, changes: list[Change]
    ) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=False), at=50.0)

        restored = registry.state("hello.desk")
        assert restored is not None
        assert (restored.value, restored.status, restored.at) == (
            LampState(on=False),
            "restored",
            50.0,
        )
        assert registry.entities() == [
            EntityInfo("hello.desk", "hello", "Desk", ("hello.lamp",), guests=False)
        ]
        assert registry.entity("hello.desk") is None
        assert changes == [StateChanged("hello.desk", None, restored)]

    def test_a_restored_entity_its_connection_did_not_add_is_offline_once_it_stopped(
        self, registry: Registry, changes: list[Change], clock: Clock
    ) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        clock.now = 200.0

        registry.stopped("hello")

        desk = registry.state("hello.desk")
        assert desk is not None
        assert (desk.value, desk.status, desk.at) == (LampState(on=True), "offline", 200.0)
        assert [e.id for e in registry.entities()] == ["hello.desk"]
        assert isinstance(changes[-1], StateChanged) and changes[-1].new == desk

    def test_restore_fills_only_an_unknown_entity(self, registry: Registry) -> None:
        registry.add("hello", Lamp("desk"))
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        registry.restore(lamp_record("hello.hall"), LampState(on=False), at=50.0)
        registry.restore(lamp_record("hello.hall"), LampState(on=True), at=60.0)

        assert registry.state("hello.desk") is None
        hall = registry.state("hello.hall")
        assert hall is not None and (hall.value, hall.at) == (LampState(on=False), 50.0)

    def test_an_added_entity_starts_from_the_restored_value(self, registry: Registry) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True, brightness=40), at=50.0)
        lamp = Lamp("desk")
        registry.add("hello", lamp)

        assert lamp.state == LampState(on=True, brightness=40)
        still = registry.state("hello.desk")
        assert still is not None and still.status == "restored"

        lamp.update(brightness=60)
        live = registry.state("hello.desk")
        assert live is not None
        assert (live.value, live.status) == (LampState(on=True, brightness=60), "live")

    def test_a_restored_value_of_another_type_is_dropped_when_the_entity_comes(
        self, registry: Registry
    ) -> None:
        registry.restore(lamp_record("hello.desk"), LampState(on=True), at=50.0)
        gauge = Gauge("desk")
        registry.add("hello", gauge)

        assert registry.state("hello.desk") is None
        assert gauge.status is None
        assert [e.types for e in registry.entities()] == [("hello.gauge",)]


class TestWatchers:
    def test_a_watcher_of_a_type_hears_only_entities_of_that_type(self, registry: Registry) -> None:
        seen: list[Change] = []
        registry.watch(seen.append, type="hello.lamp")
        dimmer = Dimmer("hall", name="Hall")
        gauge = Gauge("tank")
        registry.add("hello", dimmer)
        registry.add("hello", gauge)
        dimmer.state = LampState(on=True)
        gauge.state = GaugeState(level=3)
        registry.remove("hello.hall")

        assert [type(c) for c in seen] == [EntityAdded, StateChanged, EntityRemoved]
        assert {c.entity for c in seen} == {"hello.hall"}

    def test_a_watcher_of_an_entity_hears_only_that_entity(self, registry: Registry) -> None:
        seen: list[Change] = []
        registry.watch(seen.append, entity="hello.desk")
        desk, hall = Lamp("desk"), Lamp("hall")
        registry.add("hello", desk)
        registry.add("hello", hall)
        hall.state = LampState(on=True)
        desk.state = LampState(on=True)

        assert [(type(c), c.entity) for c in seen] == [
            (EntityAdded, "hello.desk"),
            (StateChanged, "hello.desk"),
        ]

    def test_a_watcher_of_an_entity_and_a_type_needs_both(self, registry: Registry) -> None:
        seen: list[Change] = []
        registry.watch(seen.append, type="hello.dimmer", entity="hello.desk")
        registry.add("hello", Lamp("desk"))

        assert seen == []

    def test_an_event_reaches_the_watchers(self, registry: Registry, changes: list[Change]) -> None:
        gauge = Gauge("tank")
        registry.add("hello", gauge)
        gauge.emit(Pressed(clicks=2))

        assert changes[-1] == EventEmitted("hello.tank", Pressed(clicks=2))

    def test_a_failing_watcher_does_not_stop_the_others(
        self, registry: Registry, caplog: pytest.LogCaptureFixture
    ) -> None:
        def broken(change: Change) -> None:
            raise RuntimeError("boom")

        seen: list[Change] = []
        registry.watch(broken)
        registry.watch(broken, type="hello.lamp")
        registry.watch(seen.append)
        lamp = Lamp("desk")
        registry.add("hello", lamp)
        lamp.state = LampState(on=True)

        assert len(seen) == 2
        assert registry.state("hello.desk") is not None
        assert "boom" in caplog.text

    def test_a_removed_watcher_hears_nothing(self, registry: Registry) -> None:
        seen: list[Change] = []
        removers = [
            registry.watch(seen.append),
            registry.watch(seen.append, type="hello.lamp"),
            registry.watch(seen.append, entity="hello.desk"),
        ]
        for remove in removers:
            remove()
            remove()
        registry.add("hello", Lamp("desk"))

        assert seen == []

    def test_a_watcher_removed_by_an_earlier_one_is_not_called(self, registry: Registry) -> None:
        seen: list[Change] = []
        registry.watch(lambda change: remove())
        remove = registry.watch(seen.append)
        registry.add("hello", Lamp("desk"))

        assert seen == []

    def test_a_watcher_may_remove_itself_while_it_runs(self, registry: Registry) -> None:
        seen: list[Change] = []

        def once(change: Change) -> None:
            seen.append(change)
            remove()

        remove = registry.watch(once)
        registry.add("hello", Lamp("desk"))
        registry.add("hello", Lamp("hall"))

        assert seen == [EntityAdded("hello.desk")]
