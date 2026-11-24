"""Pyright checks interface implementations.

Each `pyright: ignore` below asserts that pyright reports that error on that line:
`reportUnnecessaryTypeIgnoreComment` fails `make check` if it does not.
"""

from abc import abstractmethod

import pytest
from shelter_core import Connection, Entity, Plugin, Settings, State, action


class SpeakerState(State):
    volume: int


class Speaker(Entity[SpeakerState], package="audio"):
    @action("Set a speaker's volume")
    @abstractmethod
    async def set_volume(self, level: int) -> None: ...

    @action("Follow another speaker's volume")
    @abstractmethod
    async def follow(self, leader: "Speaker") -> None: ...


class LampState(State):
    on: bool


class Lamp(Entity[LampState], package="box"):
    pass


class Box(Connection[Settings]):
    async def start(self) -> None: ...


class Right(Speaker, package="box"):
    async def set_volume(self, level: int) -> None: ...

    async def follow(self, leader: Speaker) -> None: ...


class WrongArgumentType(Speaker, package="box"):
    async def set_volume(self, level: str) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]

    async def follow(self, leader: Speaker) -> None: ...


class WrongEntityType(Speaker, package="box"):
    async def set_volume(self, level: int) -> None: ...

    async def follow(self, leader: Lamp) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]


class MissingParameter(Speaker, package="box"):
    async def set_volume(self) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]

    async def follow(self, leader: Speaker) -> None: ...


class RenamedParameter(Speaker, package="box"):
    async def set_volume(self, volume: int) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]

    async def follow(self, leader: Speaker) -> None: ...


class WrongResult(Speaker, package="box"):
    async def set_volume(self, level: int) -> int: ...  # pyright: ignore[reportIncompatibleMethodOverride]

    async def follow(self, leader: Speaker) -> None: ...


class Unfinished(Speaker, package="box"):
    async def set_volume(self, level: int) -> None: ...


def test_a_right_implementation_loads() -> None:
    assert sorted(Plugin("box", "Box", Box, types=[Right]).operations) == [
        "audio.speaker.follow",
        "audio.speaker.set_volume",
    ]


def test_an_unfinished_implementation_cannot_be_made() -> None:
    with pytest.raises(TypeError, match="follow"):
        Unfinished("kitchen", name="Kitchen")  # pyright: ignore[reportAbstractUsage]
