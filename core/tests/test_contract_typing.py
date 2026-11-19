"""Pyright checks contract implementations.

Each `pyright: ignore` below asserts that pyright reports that error on that line:
`reportUnnecessaryTypeIgnoreComment` fails `make check` if it does not.
"""

from shelter_core import Connection, Contract, EntityType, Plugin, Ref, Settings, action


class Speaker(EntityType, contract=True):
    volume: int


class Lamp(EntityType):
    on: bool


class Speakers(Contract, namespace="speakers", entity_type=Speaker):
    @action("Set a speaker's volume")
    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...


class Right(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Speaker], level: int) -> None: ...


class WrongArgumentType(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Speaker], level: str) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]


class WrongEntityType(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Lamp], level: int) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]


class MissingParameter(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Speaker]) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]


class RenamedParameter(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Speaker], volume: int) -> None: ...  # pyright: ignore[reportIncompatibleMethodOverride]


class WrongResult(Connection[Settings], Speakers):
    async def start(self) -> None: ...

    async def set_volume(self, speaker: Ref[Speaker], level: int) -> int: ...  # pyright: ignore[reportIncompatibleMethodOverride]


def test_a_right_implementation_loads() -> None:
    assert list(Plugin("right", "Right", Right).operations) == ["speakers.set_volume"]
