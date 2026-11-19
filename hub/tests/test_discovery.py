import logging
from dataclasses import dataclass
from types import ModuleType

import pytest
from shelter.discovery import discover, entity_types
from shelter_core import Connection, Contract, EntityType, Plugin, Ref, Settings, action


class Lamp(EntityType):
    on: bool


class Screen(EntityType, contract=True):
    on: bool


class Display(Contract, namespace="display", entity_type=Screen):
    @action("Switch a screen")
    async def power(self, screen: Ref[Screen], on: bool) -> None: ...


class HelloSettings(Settings):
    pass


class Hello(Connection[HelloSettings]):
    async def start(self) -> None:
        pass


class Telly(Connection[HelloSettings], Display):
    async def start(self) -> None:
        pass

    async def power(self, screen: Ref[Screen], on: bool) -> None:
        pass


class Impostor(Connection[HelloSettings]):
    async def start(self) -> None:
        pass

    @action("Not the contract's power")
    async def power(self, on: bool) -> None:
        pass


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp])
TELLY = Plugin("telly", "Telly", Telly)
# Its own `display.power` would shadow the contract's.
IMPOSTOR = Plugin("display", "Display", Impostor)


@dataclass(frozen=True)
class Entry:
    """An installed package's entry point."""

    name: str
    value: str
    module: ModuleType | None

    def load(self) -> object:
        if self.module is None:
            raise ImportError(f"No module named {self.value!r}")
        return self.module


def entry(name: str, plugin: object = None, *, missing: bool = False) -> Entry:
    module = ModuleType(f"shelter_{name}")
    if plugin is not None:
        module.PLUGIN = plugin  # pyright: ignore[reportAttributeAccessIssue]
    return Entry(name, f"shelter_{name}", None if missing else module)


def test_plugins_are_found_by_their_entry_points() -> None:
    found = discover([entry("telly", TELLY), entry("hello", HELLO)])

    assert found == [HELLO, TELLY]


@pytest.mark.parametrize(
    "broken",
    [entry("gone", missing=True), entry("bare"), entry("odd", "not a plugin")],
    ids=["import fails", "no PLUGIN", "PLUGIN not a Plugin"],
)
def test_a_broken_plugin_is_logged_and_skipped(
    broken: Entry, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.ERROR):
        found = discover([entry("hello", HELLO), broken])

    assert found == [HELLO]
    assert broken.name in caplog.text


def test_a_second_plugin_with_the_same_id_is_skipped(caplog: pytest.LogCaptureFixture) -> None:
    again = Plugin("hello", "Hello again", Hello, types=[Lamp])

    with caplog.at_level(logging.ERROR):
        found = discover([entry("hello", HELLO), entry("hello_again", again)])

    assert found == [HELLO]
    assert "hello_again" in caplog.text


def test_a_plugin_whose_own_operation_is_a_contract_operation_is_skipped(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.ERROR):
        found = discover([entry("display", IMPOSTOR), entry("telly", TELLY)])

    assert found == [TELLY]
    assert "display.power" in caplog.text


def test_a_plugin_with_a_kernel_namespace_as_its_id_is_skipped(
    caplog: pytest.LogCaptureFixture,
) -> None:
    clients = Plugin("clients", "Clients", Hello, types=[Lamp])

    with caplog.at_level(logging.ERROR):
        found = discover([entry("clients", clients), entry("hello", HELLO)])

    assert found == [HELLO]
    assert "clients" in caplog.text


def test_entity_types_map_type_ids_to_classes() -> None:
    assert entity_types([HELLO, TELLY]) == {"hello.lamp": Lamp, "screen": Screen}
