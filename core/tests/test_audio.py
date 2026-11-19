from typing import Annotated

import pytest
from shelter_core import Connection, Entity, Option, Percent, Plugin, Ref, Settings, audio
from shelter_core.operations import OperationSpec


class PipeWire(Connection[Settings], audio.Output):
    """A typed implementation: pyright checks each override against the contract."""

    async def start(self) -> None: ...

    async def set_output(
        self,
        output: Ref[audio.AudioOutput],
        connection: Annotated[str, Option("connections")] | None = None,
    ) -> None: ...

    async def set_volume(
        self,
        output: Ref[audio.AudioOutput],
        level: Percent | None = None,
        muted: bool | None = None,
    ) -> None: ...

    async def connect(self, output: Ref[audio.AudioOutput], connected: bool) -> None: ...


@pytest.fixture
def ops() -> dict[str, OperationSpec]:
    return dict(Plugin("pipewire", "PipeWire", PipeWire).operations)


def test_operations(ops: dict[str, OperationSpec]) -> None:
    assert sorted(ops) == ["audio.connect", "audio.set_output", "audio.set_volume"]
    timeouts = {op_id: op.meta.timeout for op_id, op in ops.items()}
    assert timeouts == {"audio.connect": 30, "audio.set_output": 40, "audio.set_volume": 10}
    assert all(op.meta.guests and op.meta.agent for op in ops.values())
    assert all(op.entity_type is audio.AudioOutput for op in ops.values())


def test_set_output_offers_the_output_connections(ops: dict[str, OperationSpec]) -> None:
    speakers = Entity.create(
        "pipewire",
        "pipewire",
        "speakers",
        audio.AudioOutput,
        "Speakers",
        capabilities={"volume", "connect"},
        options={"connections": ["wired", "bluetooth"]},
    )
    props = ops["audio.set_output"].json_schema([speakers])["properties"]
    assert isinstance(props, dict)
    connection = props["connection"]
    assert isinstance(connection, dict)
    assert connection["anyOf"] == [
        {"enum": ["bluetooth", "wired"], "type": "string"},
        {"type": "null"},
    ]


def test_set_volume_level_is_a_percent(ops: dict[str, OperationSpec]) -> None:
    props = ops["audio.set_volume"].args.model_json_schema()["properties"]
    assert props["level"]["anyOf"][0] == {"maximum": 100, "minimum": 0, "type": "integer"}


def test_type_and_describe() -> None:
    assert audio.AudioOutput.type_id("pipewire") == "audio_output"
    active = audio.AudioOutput(active=True, connected=True, connection="wired", volume=40)
    assert active.describe() == "in use (the sound plays here), via wired, volume 40"
    assert audio.AudioOutput(active=False, connected=False).describe() == "not connected"
