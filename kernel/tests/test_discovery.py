import logging
from dataclasses import dataclass
from types import ModuleType

import pytest
from shelter.discovery import discover
from shelter_core import Connection, Entity, Plugin, Settings, State


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="hello"):
    pass


class HelloSettings(Settings):
    pass


class Hello(Connection[HelloSettings]):
    async def start(self) -> None:
        pass


HELLO = Plugin("hello", "Hello", Hello, types=[Lamp])
TELLY = Plugin("telly", "Telly", Hello)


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


def test_a_plugin_with_a_kernel_namespace_as_its_id_is_skipped(
    caplog: pytest.LogCaptureFixture,
) -> None:
    clients = Plugin("clients", "Clients", Hello, types=[Lamp])

    with caplog.at_level(logging.ERROR):
        found = discover([entry("clients", clients), entry("hello", HELLO)])

    assert found == [HELLO]
    assert "clients" in caplog.text
