import json

import pytest
from shelter.state import EntityState, State
from shelter_core import Entity, EntityType, PluginContractError, Ref, Step


class Lamp(EntityType):
    on: bool
    brightness: int | None = None

    def capture(self, entity: Ref["Lamp"]) -> Step | None:
        return Step(op="hello.set_lamp", args={"lamp": entity.id, "on": self.on})


class Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


type Change = tuple[str, EntityState | None, EntityState]


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def state(clock: Clock) -> State:
    return State(clock)


@pytest.fixture
def changes(state: State) -> list[Change]:
    seen: list[Change] = []
    state.on_change(lambda entity, old, new: seen.append((entity, old, new)))
    return seen


def test_set_stores_a_live_value_and_notifies(state: State, changes: list[Change]) -> None:
    state.set("hello.desk", Lamp(on=True))

    new = state.get("hello.desk")
    assert new is not None
    assert (new.value, new.status, new.at) == (Lamp(on=True), "live", 100.0)
    assert changes == [("hello.desk", None, new)]


def test_an_equal_live_value_changes_nothing(
    state: State, changes: list[Change], clock: Clock
) -> None:
    state.set("hello.desk", Lamp(on=True))
    clock.now = 200.0
    state.set("hello.desk", Lamp(on=True))

    assert len(changes) == 1
    assert state.get("hello.desk") == changes[0][2]


def test_update_merges_and_validates(state: State, changes: list[Change]) -> None:
    state.set("hello.desk", Lamp(on=True))
    state.update("hello.desk", {"brightness": 40})

    new = state.get("hello.desk")
    assert new is not None and new.value == Lamp(on=True, brightness=40)
    with pytest.raises(PluginContractError, match="brightness"):
        state.update("hello.desk", {"brightness": "very"})
    with pytest.raises(PluginContractError, match="colour"):
        state.update("hello.desk", {"colour": "red"})
    assert len(changes) == 2


def test_update_needs_a_value(state: State) -> None:
    with pytest.raises(PluginContractError, match="no value"):
        state.update("hello.desk", {"on": True})
    state.offline("hello.desk")
    with pytest.raises(PluginContractError, match="no value"):
        state.update("hello.desk", {"on": True})


def test_offline_keeps_the_value_until_a_new_one(
    state: State, changes: list[Change], clock: Clock
) -> None:
    state.set("hello.desk", Lamp(on=True))
    clock.now = 200.0
    state.offline("hello.desk")
    state.offline("hello.desk")

    off = state.get("hello.desk")
    assert off is not None
    assert (off.value, off.status, off.at) == (Lamp(on=True), "offline", 200.0)
    assert len(changes) == 2

    state.set("hello.desk", Lamp(on=True))
    back = state.get("hello.desk")
    assert back is not None and back.status == "live"
    assert len(changes) == 3


def test_offline_without_a_value(state: State, changes: list[Change]) -> None:
    state.offline("hello.desk")

    off = state.get("hello.desk")
    assert off is not None and (off.value, off.status) == (None, "offline")
    assert len(changes) == 1


def test_restore_fills_only_an_unknown_entity(state: State, changes: list[Change]) -> None:
    state.restore("hello.desk", Lamp(on=False), at=50.0)
    state.restore("hello.desk", Lamp(on=True), at=60.0)

    restored = state.get("hello.desk")
    assert restored is not None
    assert (restored.value, restored.status, restored.at) == (Lamp(on=False), "restored", 50.0)
    assert changes == [("hello.desk", None, restored)]

    state.set("hello.desk", Lamp(on=False))
    confirmed = state.get("hello.desk")
    assert confirmed is not None and confirmed.status == "live"


def test_a_change_is_encoded_once_as_the_state_message(state: State) -> None:
    state.set("hello.desk", Lamp(on=True, brightness=40))

    new = state.get("hello.desk")
    assert new is not None
    assert json.loads(new.encoded) == {
        "type": "state",
        "id": "hello.desk",
        "value": {"on": True, "brightness": 40},
        "status": "live",
        "at": 100.0,
    }
    assert state.get("hello.desk") is new


def test_a_failing_listener_does_not_stop_the_others(
    state: State, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(entity: str, old: EntityState | None, new: EntityState) -> None:
        raise RuntimeError("boom")

    seen: list[str] = []
    state.on_change(broken)
    state.on_change(lambda entity, old, new: seen.append(entity))
    state.set("hello.desk", Lamp(on=True))

    assert seen == ["hello.desk"]
    assert "boom" in caplog.text


def test_a_removed_listener_hears_nothing(state: State) -> None:
    seen: list[str] = []
    remove = state.on_change(lambda entity, old, new: seen.append(entity))
    remove()
    remove()
    state.set("hello.desk", Lamp(on=True))

    assert seen == []


def test_forget_drops_the_value_silently(state: State, changes: list[Change]) -> None:
    state.set("hello.desk", Lamp(on=True))
    state.forget("hello.desk")
    state.forget("hello.desk")

    assert state.get("hello.desk") is None
    assert len(changes) == 1


def test_forget_connection_drops_only_its_entities(state: State, changes: list[Change]) -> None:
    state.set("home.desk", Lamp(on=True))
    state.restore("home.hall", Lamp(on=False), 1.0)
    state.set("home_2.desk", Lamp(on=True))

    state.forget_connection("home")

    assert (state.get("home.desk"), state.get("home.hall")) == (None, None)
    assert state.get("home_2.desk") is not None
    assert len(changes) == 3


def test_capture_asks_the_value_for_a_step(state: State) -> None:
    lamp = Entity.create("hello", "hello", "desk", Lamp, "Desk")
    assert state.capture(lamp) is None

    state.set(lamp.id, Lamp(on=True))
    assert state.capture(lamp) == Step(op="hello.set_lamp", args={"lamp": "hello.desk", "on": True})
